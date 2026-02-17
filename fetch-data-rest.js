/**
 * Fetch Firestore data using REST API
 * Works from any environment - Node.js, Python, curl, etc.
 * 
 * Usage: node fetch-data-rest.js
 */

const PROJECT_ID = 'photorecipe-os3gr';

// Fetch all documents from ocr_sessions collection
async function fetchAllSessions() {
    const url = `https://firestore.googleapis.com/v1/projects/${PROJECT_ID}/databases/(default)/documents/ocr_sessions`;
    
    const response = await fetch(url);
    const data = await response.json();
    
    if (!data.documents) {
        return [];
    }
    
    // Convert Firestore format to regular JSON
    return data.documents.map(doc => {
        const id = doc.name.split('/').pop();
        return {
            id,
            ...parseFirestoreDocument(doc.fields)
        };
    });
}

// Fetch single document by ID
async function fetchSessionById(sessionId) {
    const url = `https://firestore.googleapis.com/v1/projects/${PROJECT_ID}/databases/(default)/documents/ocr_sessions/${sessionId}`;
    
    const response = await fetch(url);
    
    if (!response.ok) {
        return null;
    }
    
    const doc = await response.json();
    return {
        id: sessionId,
        ...parseFirestoreDocument(doc.fields)
    };
}

// Convert Firestore document format to regular JSON
function parseFirestoreDocument(fields) {
    const result = {};
    
    for (const [key, value] of Object.entries(fields || {})) {
        result[key] = parseFirestoreValue(value);
    }
    
    return result;
}

function parseFirestoreValue(value) {
    if (value.stringValue !== undefined) return value.stringValue;
    if (value.integerValue !== undefined) return parseInt(value.integerValue);
    if (value.doubleValue !== undefined) return value.doubleValue;
    if (value.booleanValue !== undefined) return value.booleanValue;
    if (value.nullValue !== undefined) return null;
    if (value.timestampValue !== undefined) return value.timestampValue;
    if (value.arrayValue !== undefined) {
        return (value.arrayValue.values || []).map(parseFirestoreValue);
    }
    if (value.mapValue !== undefined) {
        return parseFirestoreDocument(value.mapValue.fields);
    }
    return value;
}

// Main
async function main() {
    console.log('Fetching via REST API...\n');
    
    const sessions = await fetchAllSessions();
    
    console.log(`Found ${sessions.length} sessions:\n`);
    console.log(JSON.stringify(sessions, null, 2));
}

main().catch(console.error);


/*
CURL Examples:
--------------

# Get all sessions
curl "https://firestore.googleapis.com/v1/projects/photorecipe-os3gr/databases/(default)/documents/ocr_sessions"

# Get specific session
curl "https://firestore.googleapis.com/v1/projects/photorecipe-os3gr/databases/(default)/documents/ocr_sessions/YOUR_SESSION_ID"


Python Example:
---------------

import requests

PROJECT_ID = 'photorecipe-os3gr'
url = f'https://firestore.googleapis.com/v1/projects/{PROJECT_ID}/databases/(default)/documents/ocr_sessions'

response = requests.get(url)
data = response.json()
print(data)

*/
