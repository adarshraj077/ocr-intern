/**
 * Node.js script to fetch OCR data from Firestore
 * Uses REST API - no service account needed
 * 
 * Usage: node fetch-data.js
 */

const PROJECT_ID = 'photorecipe-os3gr';
const BASE_URL = `https://firestore.googleapis.com/v1/projects/${PROJECT_ID}/databases/(default)/documents`;

// Parse Firestore REST response values to plain JS
function parseValue(value) {
    if (value.stringValue !== undefined) return value.stringValue;
    if (value.integerValue !== undefined) return parseInt(value.integerValue);
    if (value.doubleValue !== undefined) return value.doubleValue;
    if (value.booleanValue !== undefined) return value.booleanValue;
    if (value.nullValue !== undefined) return null;
    if (value.timestampValue !== undefined) return value.timestampValue;
    if (value.arrayValue !== undefined) {
        return (value.arrayValue.values || []).map(parseValue);
    }
    if (value.mapValue !== undefined) {
        return parseFields(value.mapValue.fields);
    }
    return null;
}

function parseFields(fields) {
    if (!fields) return {};
    const result = {};
    for (const [key, val] of Object.entries(fields)) {
        result[key] = parseValue(val);
    }
    return result;
}

// Fetch all sessions
async function fetchAllSessions() {
    const res = await fetch(`${BASE_URL}/ocr_sessions`);
    const data = await res.json();
    
    if (!data.documents) return [];
    
    return data.documents.map(doc => ({
        id: doc.name.split('/').pop(),
        ...parseFields(doc.fields)
    }));
}

// Fetch all files for a session
async function fetchSessionFiles(sessionId) {
    const res = await fetch(`${BASE_URL}/ocr_sessions/${sessionId}/files`);
    const data = await res.json();
    
    if (!data.documents) return [];
    
    return data.documents.map(doc => ({
        id: doc.name.split('/').pop(),
        ...parseFields(doc.fields)
    }));
}

// Export to JSON file
async function exportToJson(filename = 'ocr-export.json') {
    const sessions = await fetchAllSessions();
    
    for (const session of sessions) {
        session.files = await fetchSessionFiles(session.id);
    }
    
    const { writeFileSync } = await import('fs');
    writeFileSync(filename, JSON.stringify(sessions, null, 2));
    console.log(`Exported ${sessions.length} sessions to ${filename}`);
}

// Main
async function main() {
    console.log('Fetching OCR sessions from Firestore...\n');
    
    const sessions = await fetchAllSessions();
    
    console.log(`Found ${sessions.length} sessions:\n`);
    
    for (const session of sessions) {
        console.log(`\n${'='.repeat(60)}`);
        console.log(`Session: ${session.sessionId}`);
        console.log(`Created: ${session.createdAt}`);
        console.log(`Type: ${session.sourceType}`);
        console.log(`Total Files: ${session.totalFiles}`);
        console.log(`Total Pages: ${session.totalPages}`);
        
        if (session.fileSummaries) {
            console.log('\nFiles:');
            session.fileSummaries.forEach((file, i) => {
                console.log(`  ${i + 1}. ${file.fileName} (${file.fileType}) - ${file.totalPages} page(s)`);
            });
        }
        
        const files = await fetchSessionFiles(session.id);
        console.log('\nFile Details:');
        for (const file of files) {
            console.log(`\n  📁 ${file.fileName}`);
            console.log(`     File ID: ${file.fileId}`);
            console.log(`     Type: ${file.fileType}`);
            console.log(`     Pages: ${file.totalPages}`);
            console.log(`     Text preview: ${file.combinedText?.substring(0, 100)}...`);
            
            if (file.pages) {
                file.pages.forEach(page => {
                    console.log(`\n     📄 Page ${page.pageNumber}:`);
                    console.log(`        Text: ${page.extractedText?.substring(0, 80)}...`);
                    if (page.error) {
                        console.log(`        ⚠️ Error: ${page.error}`);
                    }
                });
            }
        }
    }
    
    // Uncomment to export all data to JSON file
    // await exportToJson();
}

main().catch(console.error);
