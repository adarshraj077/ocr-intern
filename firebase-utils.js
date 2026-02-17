// Firebase Data Fetching Utilities
// These functions can be used to retrieve OCR sessions from Firestore

// Make sure Firebase is initialized before using these functions

/**
 * Fetch all OCR sessions (metadata only, without file details)
 * @returns {Promise<Array>} Array of session objects
 */
async function getAllSessions() {
    if (!db) {
        console.error('Firebase not initialized');
        return [];
    }
    
    try {
        const snapshot = await db.collection('ocr_sessions')
            .orderBy('createdAt', 'desc')
            .get();
        
        return snapshot.docs.map(doc => ({
            id: doc.id,
            ...doc.data()
        }));
    } catch (error) {
        console.error('Error fetching sessions:', error);
        return [];
    }
}

/**
 * Fetch a single session by ID (metadata only)
 * @param {string} sessionId - The session ID to fetch
 * @returns {Promise<Object|null>} Session object or null
 */
async function getSessionById(sessionId) {
    if (!db) {
        console.error('Firebase not initialized');
        return null;
    }
    
    try {
        const doc = await db.collection('ocr_sessions').doc(sessionId).get();
        if (doc.exists) {
            return { id: doc.id, ...doc.data() };
        }
        return null;
    } catch (error) {
        console.error('Error fetching session:', error);
        return null;
    }
}

/**
 * Fetch all files for a specific session
 * @param {string} sessionId - The session ID
 * @returns {Promise<Array>} Array of file objects with their pages
 */
async function getSessionFiles(sessionId) {
    if (!db) {
        console.error('Firebase not initialized');
        return [];
    }
    
    try {
        const snapshot = await db.collection('ocr_sessions')
            .doc(sessionId)
            .collection('files')
            .orderBy('fileIndex')
            .get();
        
        return snapshot.docs.map(doc => ({
            id: doc.id,
            ...doc.data()
        }));
    } catch (error) {
        console.error('Error fetching session files:', error);
        return [];
    }
}

/**
 * Fetch a specific file from a session by fileId
 * @param {string} sessionId - The session ID
 * @param {string} fileId - The file ID
 * @returns {Promise<Object|null>} File object or null
 */
async function getFileById(sessionId, fileId) {
    if (!db) {
        console.error('Firebase not initialized');
        return null;
    }
    
    try {
        const doc = await db.collection('ocr_sessions')
            .doc(sessionId)
            .collection('files')
            .doc(fileId)
            .get();
        
        if (doc.exists) {
            return { id: doc.id, ...doc.data() };
        }
        return null;
    } catch (error) {
        console.error('Error fetching file:', error);
        return null;
    }
}

/**
 * Fetch a file by its name from a session
 * @param {string} sessionId - The session ID
 * @param {string} fileName - The file name to search for
 * @returns {Promise<Object|null>} File object or null
 */
async function getFileByName(sessionId, fileName) {
    if (!db) {
        console.error('Firebase not initialized');
        return null;
    }
    
    try {
        const snapshot = await db.collection('ocr_sessions')
            .doc(sessionId)
            .collection('files')
            .where('fileName', '==', fileName)
            .limit(1)
            .get();
        
        if (!snapshot.empty) {
            const doc = snapshot.docs[0];
            return { id: doc.id, ...doc.data() };
        }
        return null;
    } catch (error) {
        console.error('Error fetching file by name:', error);
        return null;
    }
}

/**
 * Fetch complete session with all files
 * @param {string} sessionId - The session ID
 * @returns {Promise<Object|null>} Complete session with files
 */
async function getFullSession(sessionId) {
    if (!db) {
        console.error('Firebase not initialized');
        return null;
    }
    
    try {
        const session = await getSessionById(sessionId);
        if (!session) return null;
        
        const files = await getSessionFiles(sessionId);
        return {
            ...session,
            files: files
        };
    } catch (error) {
        console.error('Error fetching full session:', error);
        return null;
    }
}

/**
 * Search across all sessions for files containing specific text
 * @param {string} searchText - Text to search for
 * @returns {Promise<Array>} Array of matching files with session info
 */
async function searchFilesContainingText(searchText) {
    if (!db) {
        console.error('Firebase not initialized');
        return [];
    }
    
    try {
        const sessions = await getAllSessions();
        const results = [];
        const searchLower = searchText.toLowerCase();
        
        for (const session of sessions) {
            const files = await getSessionFiles(session.id);
            
            for (const file of files) {
                if (file.combinedText?.toLowerCase().includes(searchLower) ||
                    file.fileName?.toLowerCase().includes(searchLower)) {
                    results.push({
                        sessionId: session.id,
                        sessionCreatedAt: session.createdAt,
                        ...file
                    });
                }
            }
        }
        
        return results;
    } catch (error) {
        console.error('Error searching files:', error);
        return [];
    }
}

/**
 * Get all files of a specific type across all sessions
 * @param {string} fileType - e.g., 'application/pdf', 'image/png'
 * @returns {Promise<Array>} Array of matching files
 */
async function getFilesByType(fileType) {
    if (!db) {
        console.error('Firebase not initialized');
        return [];
    }
    
    try {
        // Use collection group query to search across all 'files' sub-collections
        const snapshot = await db.collectionGroup('files')
            .where('fileType', '==', fileType)
            .get();
        
        return snapshot.docs.map(doc => ({
            id: doc.id,
            sessionId: doc.ref.parent.parent.id,
            ...doc.data()
        }));
    } catch (error) {
        console.error('Error fetching files by type:', error);
        return [];
    }
}

/**
 * Delete a session and all its files
 * @param {string} sessionId - The session ID to delete
 * @returns {Promise<boolean>} Success status
 */
async function deleteSession(sessionId) {
    if (!db) {
        console.error('Firebase not initialized');
        return false;
    }
    
    try {
        // First delete all files in the sub-collection
        const filesSnapshot = await db.collection('ocr_sessions')
            .doc(sessionId)
            .collection('files')
            .get();
        
        const batch = db.batch();
        filesSnapshot.docs.forEach(doc => {
            batch.delete(doc.ref);
        });
        
        // Delete the main session document
        batch.delete(db.collection('ocr_sessions').doc(sessionId));
        
        await batch.commit();
        console.log('Session and files deleted:', sessionId);
        return true;
    } catch (error) {
        console.error('Error deleting session:', error);
        return false;
    }
}

/**
 * Delete a specific file from a session
 * @param {string} sessionId - The session ID
 * @param {string} fileId - The file ID to delete
 * @returns {Promise<boolean>} Success status
 */
async function deleteFile(sessionId, fileId) {
    if (!db) {
        console.error('Firebase not initialized');
        return false;
    }
    
    try {
        await db.collection('ocr_sessions')
            .doc(sessionId)
            .collection('files')
            .doc(fileId)
            .delete();
        
        // Update session metadata
        const sessionRef = db.collection('ocr_sessions').doc(sessionId);
        const session = await sessionRef.get();
        
        if (session.exists) {
            const data = session.data();
            const updatedSummaries = data.fileSummaries.filter(f => f.fileId !== fileId);
            await sessionRef.update({
                totalFiles: updatedSummaries.length,
                fileSummaries: updatedSummaries
            });
        }
        
        console.log('File deleted:', fileId);
        return true;
    } catch (error) {
        console.error('Error deleting file:', error);
        return false;
    }
}

/**
 * Get session count
 * @returns {Promise<number>} Total number of sessions
 */
async function getSessionCount() {
    if (!db) {
        console.error('Firebase not initialized');
        return 0;
    }
    
    try {
        const snapshot = await db.collection('ocr_sessions').get();
        return snapshot.size;
    } catch (error) {
        console.error('Error counting sessions:', error);
        return 0;
    }
}

/**
 * Get sessions by date range
 * @param {Date} startDate - Start date
 * @param {Date} endDate - End date
 * @returns {Promise<Array>} Array of session objects
 */
async function getSessionsByDateRange(startDate, endDate) {
    if (!db) {
        console.error('Firebase not initialized');
        return [];
    }
    
    try {
        const snapshot = await db.collection('ocr_sessions')
            .where('createdAt', '>=', startDate.toISOString())
            .where('createdAt', '<=', endDate.toISOString())
            .orderBy('createdAt', 'desc')
            .get();
        
        return snapshot.docs.map(doc => ({
            id: doc.id,
            ...doc.data()
        }));
    } catch (error) {
        console.error('Error fetching sessions:', error);
        return [];
    }
}

/**
 * Get sessions by source type
 * @param {string} sourceType - 'image', 'pdf', or 'mixed'
 * @returns {Promise<Array>} Array of session objects
 */
async function getSessionsByType(sourceType) {
    if (!db) {
        console.error('Firebase not initialized');
        return [];
    }
    
    try {
        const snapshot = await db.collection('ocr_sessions')
            .where('sourceType', '==', sourceType)
            .orderBy('createdAt', 'desc')
            .get();
        
        return snapshot.docs.map(doc => ({
            id: doc.id,
            ...doc.data()
        }));
    } catch (error) {
        console.error('Error fetching sessions:', error);
        return [];
    }
}

// Export for use in other modules
export {
    getAllSessions,
    getSessionById,
    getSessionFiles,
    getFileById,
    getFileByName,
    getFullSession,
    searchFilesContainingText,
    getFilesByType,
    deleteSession,
    deleteFile,
    getSessionCount,
    getSessionsByDateRange,
    getSessionsByType
};
