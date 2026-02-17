// Configure PDF.js worker
pdfjsLib.GlobalWorkerOptions.workerSrc = 'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js';

// Firebase Configuration from environment variables
const firebaseConfig = {
    apiKey: import.meta.env.VITE_FIREBASE_API_KEY,
    authDomain: import.meta.env.VITE_FIREBASE_AUTH_DOMAIN,
    projectId: import.meta.env.VITE_FIREBASE_PROJECT_ID,
    storageBucket: import.meta.env.VITE_FIREBASE_STORAGE_BUCKET,
    messagingSenderId: import.meta.env.VITE_FIREBASE_MESSAGING_SENDER_ID,
    appId: import.meta.env.VITE_FIREBASE_APP_ID
};

// Debug: log loaded config
console.log('Firebase config loaded:', {
    apiKey: firebaseConfig.apiKey ? 'set' : ' missing',
    authDomain: firebaseConfig.authDomain ? 'set' : ' missing',
    projectId: firebaseConfig.projectId ? 'set' : ' missing',
    storageBucket: firebaseConfig.storageBucket ? 'set' : ' missing',
    messagingSenderId: firebaseConfig.messagingSenderId ? 'set' : ' missing',
    appId: firebaseConfig.appId ? 'set' : ' missing',
});

// Initialize Firebase
let db = null;
if (firebaseConfig.apiKey && firebaseConfig.apiKey !== 'YOUR_FIREBASE_API_KEY') {
    try {
        // Check if Firebase is already initialized
        if (!firebase.apps.length) {
            firebase.initializeApp(firebaseConfig);
        }
        db = firebase.firestore();
        console.log(' Firebase initialized successfully, db:', db ? 'ready' : 'null');
    } catch (error) {
        console.error('Firebase initialization failed:', error);
        console.log('App will work without cloud storage');
    }
} else {
    console.log(' Firebase not configured - running in local mode');
    console.log('apiKey value:', JSON.stringify(firebaseConfig.apiKey));
}

// API Key from environment variables
const API_KEY = import.meta.env.VITE_HF_API_KEY;

// DOM Elements
const uploadArea = document.getElementById('uploadArea');
const fileInput = document.getElementById('fileInput');
const previewGrid = document.getElementById('previewGrid');
const previewPlaceholder = document.getElementById('previewPlaceholder');
const previewContainer = document.getElementById('previewContainer');
const previewImage = document.getElementById('previewImage');
const thumbnailStrip = document.getElementById('thumbnailStrip');
const currentFileName = document.getElementById('currentFileName');
const clearBtn = document.getElementById('clearBtn');
const extractBtn = document.getElementById('extractBtn');
const progressContainer = document.getElementById('progressContainer');
const progressFill = document.getElementById('progressFill');
const progressText = document.getElementById('progressText');
const resultsContent = document.getElementById('resultsContent');
const formattedContent = document.getElementById('formattedContent');
const rawContent = document.getElementById('rawContent');
const emptyState = document.getElementById('emptyState');
const copyAllBtn = document.getElementById('copyAllBtn');
const downloadBtn = document.getElementById('downloadBtn');
const downloadJsonBtn = document.getElementById('downloadJsonBtn');
const toast = document.getElementById('toast');
const tabBtns = document.querySelectorAll('.tab-btn');
const zoomInBtn = document.getElementById('zoomInBtn');
const zoomOutBtn = document.getElementById('zoomOutBtn');
const zoomLevel = document.getElementById('zoomLevel');
const refreshBtn = document.getElementById('refreshBtn');
const copyAllBtn2 = document.getElementById('copyAllBtn2');
const downloadTxtBtn = document.getElementById('downloadTxtBtn');
const downloadJsonBtn2 = document.getElementById('downloadJsonBtn2');

// State
let imageQueue = []; // Array of { id, name, dataUrl, type, originalFile, pageNumber }
let fileMap = new Map(); // Track original files and their pages
let currentPreviewIndex = 0; // Currently displayed image index
let currentZoom = 100; // Zoom percentage
const MAX_PAGES = 10;

// Current OCR Session - Single source of truth
let ocrSession = null;

// API configuration
const API_BASE_URL = 'https://router.huggingface.co/v1';
const MODEL = 'Qwen/Qwen3-VL-8B-Instruct:novita';

// Generate unique IDs
function generateSessionId() {
    return `ocr_${new Date().toISOString().replace(/[:.]/g, '-')}`;
}

function generateFileId(index) {
    return `file_${index + 1}`;
}

function generateImageId(fileIndex, pageIndex) {
    return `img_${fileIndex + 1}_${pageIndex + 1}`;
}

// Sanitize filename for use as Firestore document key
function sanitizeFileName(fileName) {
    return fileName
        .replace(/[\/\\?%*:|"<>]/g, '_')  // Replace invalid chars
        .replace(/\s+/g, '_')              // Replace spaces
        .replace(/\.+/g, '.')              // Collapse multiple dots
        .substring(0, 100);                 // Limit length
}


// Drag and drop handlers
uploadArea.addEventListener('dragover', (e) => {
    e.preventDefault();
    uploadArea.classList.add('dragover');
});

uploadArea.addEventListener('dragleave', () => {
    uploadArea.classList.remove('dragover');
});

uploadArea.addEventListener('drop', (e) => {
    e.preventDefault();
    uploadArea.classList.remove('dragover');
    handleFiles(e.dataTransfer.files);
});

uploadArea.addEventListener('click', (e) => {
    if (e.target !== fileInput && !e.target.closest('.upload-btn')) {
        if (imageQueue.length === 0) {
            fileInput.click();
        }
    }
});

fileInput.addEventListener('change', (e) => {
    handleFiles(e.target.files);
    fileInput.value = '';
});

// Clear all files
clearBtn.addEventListener('click', () => {
    imageQueue = [];
    fileMap.clear();
    ocrSession = null;
    currentPreviewIndex = 0;
    updatePreview();
    clearResults();
});

// Tab switching
tabBtns.forEach(btn => {
    btn.addEventListener('click', () => {
        tabBtns.forEach(b => b.classList.remove('active'));
        btn.classList.add('active');
        
        const tab = btn.dataset.tab;
        if (tab === 'formatted') {
            formattedContent.classList.add('active');
            rawContent.classList.remove('active');
        } else {
            rawContent.classList.add('active');
            formattedContent.classList.remove('active');
        }
    });
});

// Zoom controls
zoomInBtn.addEventListener('click', () => {
    if (currentZoom < 200) {
        currentZoom += 25;
        updateZoom();
    }
});

zoomOutBtn.addEventListener('click', () => {
    if (currentZoom > 50) {
        currentZoom -= 25;
        updateZoom();
    }
});

function updateZoom() {
    zoomLevel.textContent = `${currentZoom}%`;
    resultsContent.style.fontSize = `${currentZoom}%`;
}

// Refresh button (re-extract)
refreshBtn.addEventListener('click', async () => {
    if (imageQueue.length > 0 && API_KEY) {
        await extractText(API_KEY);
    }
});

// Clear results
function clearResults() {
    formattedContent.innerHTML = '';
    rawContent.innerHTML = '';
    emptyState.style.display = 'flex';
}

// Handle file selection
async function handleFiles(files) {
    for (const file of files) {
        if (imageQueue.length >= MAX_PAGES) {
            showToast(`Maximum ${MAX_PAGES} pages allowed`, 'error');
            break;
        }

        if (file.type === 'application/pdf') {
            await processPDF(file);
        } else if (file.type.startsWith('image/')) {
            await processImage(file);
        } else {
            showToast(`Unsupported file type: ${file.type}`, 'error');
        }
    }
    updatePreview();
}

// Process image file
async function processImage(file) {
    return new Promise((resolve) => {
        const reader = new FileReader();
        reader.onload = (e) => {
            if (imageQueue.length < MAX_PAGES) {
                const fileId = `file_${Date.now()}`;
                imageQueue.push({
                    id: Date.now() + Math.random(),
                    name: file.name,
                    dataUrl: e.target.result,
                    type: 'image',
                    originalFileName: file.name,
                    originalFileType: file.type,
                    fileId: fileId,
                    pageNumber: 1
                });
                
                // Track in fileMap
                if (!fileMap.has(file.name)) {
                    fileMap.set(file.name, {
                        fileName: file.name,
                        fileType: file.type,
                        fileId: fileId,
                        pages: []
                    });
                }
            }
            resolve();
        };
        reader.readAsDataURL(file);
    });
}

// Process PDF file
async function processPDF(file) {
    try {
        const arrayBuffer = await file.arrayBuffer();
        const pdf = await pdfjsLib.getDocument({ data: arrayBuffer }).promise;
        const numPages = Math.min(pdf.numPages, MAX_PAGES - imageQueue.length);
        const fileId = `file_${Date.now()}`;

        // Initialize file tracking
        if (!fileMap.has(file.name)) {
            fileMap.set(file.name, {
                fileName: file.name,
                fileType: file.type,
                fileId: fileId,
                pages: []
            });
        }

        for (let i = 1; i <= numPages; i++) {
            if (imageQueue.length >= MAX_PAGES) break;

            const page = await pdf.getPage(i);
            const scale = 2; // Higher scale for better OCR accuracy
            const viewport = page.getViewport({ scale });

            const canvas = document.createElement('canvas');
            const context = canvas.getContext('2d');
            canvas.width = viewport.width;
            canvas.height = viewport.height;

            await page.render({
                canvasContext: context,
                viewport: viewport
            }).promise;

            imageQueue.push({
                id: Date.now() + Math.random(),
                name: `${file.name} - Page ${i}`,
                dataUrl: canvas.toDataURL('image/png'),
                type: 'pdf-page',
                originalFileName: file.name,
                originalFileType: file.type,
                fileId: fileId,
                pageNumber: i
            });
        }

        if (pdf.numPages > numPages) {
            showToast(`Only first ${numPages} pages added (max ${MAX_PAGES})`, 'error');
        }
    } catch (error) {
        console.error('PDF processing error:', error);
        showToast('Error processing PDF file', 'error');
    }
}

// Update preview grid
function updatePreview() {
    previewGrid.innerHTML = '';

    if (imageQueue.length === 0) {
        // Show placeholder, hide preview
        previewPlaceholder.hidden = false;
        previewContainer.hidden = true;
        thumbnailStrip.hidden = true;
        currentFileName.textContent = 'No document selected';
        extractBtn.disabled = true;
        return;
    }

    // Hide placeholder, show preview
    previewPlaceholder.hidden = true;
    previewContainer.hidden = false;
    thumbnailStrip.hidden = imageQueue.length <= 1;
    extractBtn.disabled = false;

    // Update current file name
    const currentItem = imageQueue[currentPreviewIndex];
    currentFileName.textContent = currentItem ? currentItem.name : 'No document selected';

    // Update main preview image
    if (currentItem) {
        previewImage.src = currentItem.dataUrl;
    }

    // Build thumbnail strip
    imageQueue.forEach((item, index) => {
        const div = document.createElement('div');
        div.className = `preview-item ${index === currentPreviewIndex ? 'active' : ''}`;
        div.innerHTML = `
            <img src="${item.dataUrl}" alt="${item.name}">
            <button class="remove-btn" data-index="${index}">×</button>
            <span class="page-label">${index + 1}</span>
        `;
        
        // Click to select this image
        div.addEventListener('click', (e) => {
            if (!e.target.classList.contains('remove-btn')) {
                currentPreviewIndex = index;
                updatePreview();
            }
        });
        
        previewGrid.appendChild(div);
    });

    // Add remove button handlers
    previewGrid.querySelectorAll('.remove-btn').forEach(btn => {
        btn.addEventListener('click', (e) => {
            e.stopPropagation();
            const index = parseInt(btn.dataset.index);
            imageQueue.splice(index, 1);
            if (currentPreviewIndex >= imageQueue.length) {
                currentPreviewIndex = Math.max(0, imageQueue.length - 1);
            }
            updatePreview();
        });
    });
}

// Extract text button handler
extractBtn.addEventListener('click', async () => {
    if (imageQueue.length === 0) {
        showToast('Please add images or PDF files', 'error');
        return;
    }

    await extractText(API_KEY);
});

// Main extraction function
async function extractText(apiKey) {
    // Initialize OCR Session
    const now = new Date();
    const sessionId = generateSessionId();
    
    ocrSession = {
        sessionId: sessionId,
        createdAt: now.toISOString(),
        model: MODEL,
        sourceType: determineSourceType(),
        totalFiles: 0,
        totalPages: 0,
        files: {},  // Object keyed by fileName for easy lookup
        filesList: [], // Array for ordered display
        fullText: ""
    };

    // Group images by original file
    const fileGroups = new Map();
    imageQueue.forEach((item, index) => {
        const key = item.originalFileName || item.name;
        if (!fileGroups.has(key)) {
            fileGroups.set(key, {
                fileName: item.originalFileName || item.name,
                fileType: item.originalFileType || 'image/unknown',
                fileId: item.fileId || generateFileId(fileGroups.size),
                items: []
            });
        }
        fileGroups.get(key).items.push({ ...item, queueIndex: index });
    });

    // UI updates
    extractBtn.disabled = true;
    extractBtn.querySelector('.btn-text').textContent = 'Processing...';
    extractBtn.querySelector('.btn-loader').hidden = false;
    progressContainer.hidden = false;
    clearResults();

    const results = [];
    const total = imageQueue.length;
    let processedCount = 0;
    const allTexts = [];
    let fileIndex = 0;

    // Process each file group
    for (const [fileName, fileData] of fileGroups) {
        const fileResult = {
            fileId: fileData.fileId,
            fileName: fileData.fileName,
            fileType: fileData.fileType,
            fileIndex: fileIndex,
            uploadedAt: new Date().toISOString(),
            totalPages: fileData.items.length,
            pages: {},  // Object keyed by page number
            pagesList: [], // Array for ordered display
            combinedText: ""
        };

        const fileTexts = [];

        for (const item of fileData.items) {
            progressFill.style.width = `${(processedCount / total) * 100}%`;
            progressText.textContent = `Processing ${processedCount + 1}/${total}: ${item.name}`;

            const pageData = {
                pageNumber: item.pageNumber || 1,
                imageId: generateImageId(fileIndex, item.pageNumber || 1),
                pageName: item.name,
                extractedText: null,
                error: null,
                confidence: null,
                processedAt: new Date().toISOString(),
                rawResponse: {
                    provider: "huggingface",
                    finishReason: null
                }
            };

            try {
                const apiResponse = await callOCRAPI(apiKey, item.dataUrl);
                const text = apiResponse.text;
                
                pageData.extractedText = text;
                pageData.rawResponse.finishReason = apiResponse.finishReason || "stop";

                results.push({
                    name: item.name,
                    text: text,
                    success: true
                });
                allTexts.push(text);
                fileTexts.push(text);
            } catch (error) {
                console.error(`Error processing ${item.name}:`, error);
                
                pageData.error = error.message || 'Failed to extract text';
                pageData.rawResponse.finishReason = "error";

                results.push({
                    name: item.name,
                    text: error.message || 'Failed to extract text',
                    success: false
                });
            }
            
            // Add to pages object (keyed by page number)
            fileResult.pages[`page_${pageData.pageNumber}`] = pageData;
            fileResult.pagesList.push(pageData);
            processedCount++;
        }

        // Combine all text for this file
        fileResult.combinedText = fileTexts.join('\n\n');
        
        // Add to files object (keyed by sanitized filename) and array
        const safeFileName = sanitizeFileName(fileName);
        ocrSession.files[safeFileName] = fileResult;
        ocrSession.filesList.push(fileResult);
        fileIndex++;
    }

    // Update session metadata
    ocrSession.totalFiles = fileIndex;
    ocrSession.totalPages = processedCount;
    ocrSession.fullText = allTexts.join('\n\n---\n\n');

    // Complete progress
    progressFill.style.width = '100%';
    progressText.textContent = 'Complete!';

    // Display results
    displayResults(results);

    // Save to Firebase with structured data
    await saveToFirebase(ocrSession);

    // Reset UI
    setTimeout(() => {
        extractBtn.disabled = false;
        extractBtn.querySelector('.btn-text').textContent = 'Extract Text';
        extractBtn.querySelector('.btn-loader').hidden = true;
        progressContainer.hidden = true;
        progressFill.style.width = '0%';
    }, 1000);
}

// Determine source type based on uploaded files
function determineSourceType() {
    const types = new Set(imageQueue.map(item => item.type));
    if (types.has('image') && types.has('pdf-page')) return 'mixed';
    if (types.has('pdf-page')) return 'pdf';
    return 'image';
}

// Save session to Firebase
async function saveToFirebase(session) {
    if (!db) {
        console.log('❌ db is null - Firebase not configured, skipping cloud save');
        showToast('Results saved locally (Firebase not configured)', 'success');
        return;
    }

    console.log('Attempting Firebase save...');
    console.log('Session ID:', session.sessionId);

    try {
        // Build a clean flat document (no sub-collections)
        // Only include combinedText/fullText when they add value (multiple pages/files)
        const totalPagesCount = session.totalPages || 0;
        const totalFilesCount = session.totalFiles || 0;
        
        const doc = {
            sessionId: session.sessionId,
            createdAt: session.createdAt,
            model: session.model,
            sourceType: session.sourceType,
            totalFiles: totalFilesCount,
            totalPages: totalPagesCount,
            // Only include fullText if multiple files exist
            ...(totalFilesCount > 1 && { fullText: session.fullText || "" }),
            files: session.filesList.map(f => ({
                fileId: f.fileId || "",
                fileName: f.fileName || "",
                fileType: f.fileType || "",
                fileIndex: f.fileIndex || 0,
                uploadedAt: f.uploadedAt || "",
                totalPages: f.totalPages || 0,
                // Only include combinedText if multiple pages in this file
                ...(f.totalPages > 1 && { combinedText: f.combinedText || "" }),
                pages: f.pagesList.map(p => ({
                    pageNumber: p.pageNumber || 1,
                    imageId: p.imageId || "",
                    pageName: p.pageName || "",
                    extractedText: p.extractedText || "",
                    error: p.error || "",
                    processedAt: p.processedAt || "",
                    finishReason: p.rawResponse?.finishReason || ""
                }))
            }))
        };

        await db.collection('ocr_sessions').doc(session.sessionId).set(doc);
        
        console.log('✅ Session saved to Firebase:', session.sessionId);
        showToast('Results saved to cloud!', 'success');
    } catch (error) {
        console.error('❌ Firebase save error:', error);
        console.error('Error code:', error.code);
        console.error('Error message:', error.message);
        showToast('Cloud save failed - results available locally', 'error');
    }
}

// Call the Hugging Face API for OCR
async function callOCRAPI(apiKey, imageDataUrl) {
    const response = await fetch(`${API_BASE_URL}/chat/completions`, {
        method: 'POST',
        headers: {
            'Authorization': `Bearer ${apiKey}`,
            'Content-Type': 'application/json'
        },
        body: JSON.stringify({
            model: MODEL,
            messages: [
                {
                    role: 'user',
                    content: [
                        {
                            type: 'text',
                            text: `You are an expert OCR system. Extract ALL text from this image with maximum accuracy. 

Instructions:
- Extract every single word, number, and character visible in the image
- Preserve the original formatting, layout, and structure as much as possible
- Include headers, paragraphs, lists, tables, captions, and any other text elements
- If there are multiple columns, process them in reading order
- Do not describe the image - only output the extracted text
- If the image contains handwritten text, do your best to transcribe it accurately
- If text is unclear, make your best interpretation but include [unclear] if highly uncertain
- Output ONLY the extracted text, nothing else`
                        },
                        {
                            type: 'image_url',
                            image_url: {
                                url: imageDataUrl
                            }
                        }
                    ]
                }
            ],
            max_tokens: 4096,
            temperature: 0.1 // Low temperature for more accurate/deterministic output
        })
    });

    if (!response.ok) {
        const errorData = await response.json().catch(() => ({}));
        throw new Error(errorData.error?.message || `API Error: ${response.status}`);
    }

    const data = await response.json();
    
    if (!data.choices || !data.choices[0] || !data.choices[0].message) {
        throw new Error('Invalid API response');
    }

    return {
        text: data.choices[0].message.content,
        finishReason: data.choices[0].finish_reason || 'stop'
    };
}

// Display extraction results
function displayResults(results) {
    emptyState.style.display = 'none';
    formattedContent.innerHTML = '';
    rawContent.innerHTML = '';

    // Formatted output
    results.forEach((result, index) => {
        const div = document.createElement('div');
        div.className = `result-item ${result.success ? '' : 'error'}`;
        div.innerHTML = `
            <h4>${result.name}</h4>
            <div class="formatted-text">${formatText(result.text)}</div>
        `;
        formattedContent.appendChild(div);
    });

    // Raw output
    const allRawText = results
        .map(r => `=== ${r.name} ===\n${r.text}`)
        .join('\n\n---\n\n');
    
    rawContent.innerHTML = `<pre class="raw-text">${escapeHtml(allRawText)}</pre>`;

    // Show formatted tab by default
    tabBtns.forEach(b => b.classList.remove('active'));
    document.querySelector('[data-tab="formatted"]').classList.add('active');
    formattedContent.classList.add('active');
    rawContent.classList.remove('active');

    // Scroll results into view
    resultsContent.scrollIntoView({ behavior: 'smooth' });
}

// Format text with paragraphs
function formatText(text) {
    if (!text) return '';
    return escapeHtml(text)
        .split('\n\n')
        .map(p => `<p>${p.replace(/\n/g, '<br>')}</p>`)
        .join('');
}

// Escape HTML to prevent XSS
function escapeHtml(text) {
    const div = document.createElement('div');
    div.textContent = text;
    return div.innerHTML;
}

// Copy all text
function copyAllText() {
    const rawTextEl = rawContent.querySelector('.raw-text');
    if (!rawTextEl) {
        showToast('No text to copy', 'error');
        return;
    }
    
    const allText = rawTextEl.textContent;

    navigator.clipboard.writeText(allText)
        .then(() => showToast('Copied to clipboard!', 'success'))
        .catch(() => showToast('Failed to copy', 'error'));
}

// Download text file
function downloadTxt() {
    const rawTextEl = rawContent.querySelector('.raw-text');
    if (!rawTextEl) {
        showToast('No text to download', 'error');
        return;
    }
    
    const allText = rawTextEl.textContent;

    const blob = new Blob([allText], { type: 'text/plain' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `ocr-results-${new Date().toISOString().slice(0, 10)}.txt`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);

    showToast('Downloaded!', 'success');
}

// Download results as JSON file
function downloadJson() {
    if (!ocrSession) {
        showToast('No OCR results to download', 'error');
        return;
    }

    const jsonString = JSON.stringify(ocrSession, null, 2);
    const blob = new Blob([jsonString], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${ocrSession.sessionId}.json`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);

    showToast('JSON Downloaded!', 'success');
}

// Attach event listeners
copyAllBtn.addEventListener('click', copyAllText);
copyAllBtn2.addEventListener('click', copyAllText);
downloadBtn.addEventListener('click', downloadTxt);
downloadTxtBtn.addEventListener('click', downloadTxt);
downloadJsonBtn.addEventListener('click', downloadJson);
downloadJsonBtn2.addEventListener('click', downloadJson);

// Toast notification
function showToast(message, type = 'success') {
    toast.textContent = message;
    toast.className = `toast ${type} show`;
    setTimeout(() => {
        toast.classList.remove('show');
    }, 3000);
}
