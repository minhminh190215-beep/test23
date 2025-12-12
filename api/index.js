// Flow Gen V16 - Backend API with Key Authentication
// Endpoints: verify-key, uploadUserImage, batchGenerateImages

const API_KEY = "AIzaSyBtrm0o5ab1c-Ec8ZuLcGt3oJAA5VWt3pY";
const SANDBOX_URL = "https://aisandbox-pa.googleapis.com/v1";
const LABS_URL = "https://labs.google";
const USER_AGENT = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

// ============================================
// KEY VALIDATION
// ============================================
function getValidKeys() {
    // Đọc từ Environment Variable
    // Format: "key1,key2,key3" hoặc "key1, key2, key3"
    const keysStr = process.env.VALID_KEYS || '';
    return keysStr.split(',').map(k => k.trim()).filter(k => k.length > 0);
}

function isValidKey(key) {
    if (!key) return false;
    const validKeys = getValidKeys();
    
    // Nếu không có key nào được set -> cho phép tất cả (dev mode)
    if (validKeys.length === 0) {
        console.log('[auth] No VALID_KEYS set, allowing all requests (dev mode)');
        return true;
    }
    
    return validKeys.includes(key);
}

// Helper: Parse JSON body
async function parseBody(req) {
    return new Promise((resolve) => {
        let data = '';
        req.on('data', chunk => data += chunk);
        req.on('end', () => {
            try { resolve(JSON.parse(data)); }
            catch { resolve({}); }
        });
    });
}

// Helper: CORS headers
function setCors(res) {
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization, X-Access-Key');
}

// ============================================
// ENDPOINT: Verify Key
// ============================================
async function handleVerifyKey(req, res, body) {
    const { accessKey } = body;
    
    if (!accessKey) {
        return res.status(400).json({ valid: false, error: 'Key is required' });
    }
    
    const valid = isValidKey(accessKey);
    console.log(`[verify-key] Key: ${accessKey.substring(0, 8)}... Valid: ${valid}`);
    
    if (valid) {
        res.status(200).json({ valid: true, message: 'Key is valid' });
    } else {
        res.status(401).json({ valid: false, error: 'Invalid key' });
    }
}

// ============================================
// ENDPOINT: Upload Reference Image
// ============================================
async function handleUploadImage(req, res, body, accessKey) {
    const { bearerToken, payload } = body;
    
    if (!bearerToken || !payload) {
        console.log('[uploadImage] Missing params:', { hasBearerToken: !!bearerToken, hasPayload: !!payload });
        return res.status(400).json({ error: 'bearerToken and payload are required' });
    }

    try {
        console.log('[uploadImage] Starting upload...');
        console.log('[uploadImage] Token:', bearerToken.substring(0, 30) + '...');
        console.log('[uploadImage] ImageInput:', {
            hasMimeType: !!payload?.imageInput?.mimeType,
            hasRawBytes: !!payload?.imageInput?.rawImageBytes,
            bytesLength: payload?.imageInput?.rawImageBytes?.length
        });

        const url = `${SANDBOX_URL}:uploadUserImage?key=${API_KEY}`;
        
        const response = await fetch(url, {
            method: 'POST',
            headers: {
                'Authorization': `Bearer ${bearerToken}`,
                'Content-Type': 'text/plain;charset=UTF-8',
                'Referer': `${LABS_URL}/`,
                'Origin': LABS_URL,
                'User-Agent': USER_AGENT,
                'x-goog-api-client': 'gl-js/ fire/10.7.0',
                'x-client-data': 'CKS1yQE=',
            },
            body: JSON.stringify(payload)
        });

        const text = await response.text();
        console.log('[uploadImage] Status:', response.status);
        console.log('[uploadImage] Response:', text.substring(0, 500));

        // Check if response is HTML (error page)
        if (text.trim().startsWith('<') || text.includes('<!DOCTYPE') || text.includes('<html')) {
            console.error('[uploadImage] Received HTML instead of JSON');
            
            // Parse error from HTML if possible
            let errorMsg = 'Server returned HTML error page';
            
            if (response.status === 401 || response.status === 403) {
                errorMsg = 'Token expired or invalid. Please get a new token from Flow.';
            } else if (response.status === 429) {
                errorMsg = 'Rate limit exceeded. Please wait a few minutes.';
            } else if (response.status >= 500) {
                errorMsg = 'Google server error. Please try again later.';
            } else if (response.status === 400) {
                errorMsg = 'Bad request. Check if token and payload are correct.';
            }
            
            return res.status(response.status || 500).json({ 
                error: errorMsg,
                details: 'Received HTML instead of JSON from Google API'
            });
        }

        let data;
        try {
            data = JSON.parse(text);
        } catch (e) {
            console.error('[uploadImage] JSON parse error:', e.message);
            console.error('[uploadImage] Response text:', text.substring(0, 300));
            
            // Try to extract error info from non-JSON response
            let errorMsg = 'Invalid response from Google API';
            if (response.status === 401 || response.status === 403) {
                errorMsg = 'Token expired or unauthorized';
            } else if (response.status === 429) {
                errorMsg = 'Rate limit exceeded';
            }
            
            return res.status(response.status || 500).json({ 
                error: errorMsg,
                details: text.substring(0, 200)
            });
        }

        if (!response.ok) {
            console.error('[uploadImage] HTTP error:', response.status, data);
            throw new Error(data?.error?.message || `Upload failed: ${response.status}`);
        }

        const mediaId = data?.mediaGenerationId?.mediaGenerationId || 
                       data?.name || 
                       data?.imageId ||
                       data?.id;

        console.log('[uploadImage] Extracted mediaId:', mediaId);

        res.status(200).json({
            success: !!mediaId,
            mediaId: mediaId,
            raw: data
        });

    } catch (error) {
        console.error('[uploadImage] Error:', error.message);
        res.status(500).json({ error: error.message });
    }
}

// ============================================
// ENDPOINT: Batch Generate Images
// ============================================
async function handleGenerateImages(req, res, body, accessKey) {
    const { bearerToken, projectId, payload } = body;

    if (!bearerToken || !projectId || !payload) {
        return res.status(400).json({ error: 'bearerToken, projectId and payload are required' });
    }

    try {
        console.log('[generate] Starting generation...');
        console.log('[generate] ProjectId:', projectId);

        const url = `${SANDBOX_URL}/projects/${projectId}/flowMedia:batchGenerateImages`;

        const response = await fetch(url, {
            method: 'POST',
            headers: {
                'Authorization': `Bearer ${bearerToken}`,
                'Content-Type': 'text/plain;charset=UTF-8',
                'Referer': `${LABS_URL}/`,
                'User-Agent': USER_AGENT,
                'x-browser-channel': 'stable',
                'x-browser-copyright': 'Copyright 2025 Google LLC. All rights reserved.',
                'x-browser-year': '2025',
            },
            body: JSON.stringify(payload)
        });

        const data = await response.json();
        console.log('[generate] Status:', response.status);
        console.log('[generate] Response:', JSON.stringify(data).substring(0, 500));

        if (!response.ok) {
            throw new Error(data?.error?.message || `Generate failed: ${response.status}`);
        }

        res.status(200).json(data);

    } catch (error) {
        console.error('[generate] Error:', error.message);
        res.status(500).json({ error: error.message });
    }
}

// ============================================
// MAIN HANDLER
// ============================================
module.exports = async function handler(req, res) {
    setCors(res);

    if (req.method === 'OPTIONS') {
        return res.status(200).end();
    }

    const path = req.url.split('?')[0];
    console.log(`[${new Date().toISOString()}] ${req.method} ${path}`);

    if (req.method !== 'POST') {
        return res.status(405).json({ error: 'Method not allowed' });
    }

    const body = await parseBody(req);
    
    // Get access key from header or body
    const accessKey = req.headers['x-access-key'] || body.accessKey;

    try {
        // Verify key endpoint - no auth required
        if (path === '/api/proxy/verify-key') {
            return await handleVerifyKey(req, res, body);
        }
        
        // All other endpoints require valid key
        if (!isValidKey(accessKey)) {
            console.log('[auth] Invalid key attempt:', accessKey?.substring(0, 8) || 'none');
            return res.status(401).json({ error: 'Invalid or missing access key' });
        }
        
        if (path === '/api/proxy/uploadUserImage') {
            return await handleUploadImage(req, res, body, accessKey);
        }
        if (path === '/api/proxy/batchGenerateImages') {
            return await handleGenerateImages(req, res, body, accessKey);
        }

        return res.status(404).json({ error: `Unknown endpoint: ${path}` });

    } catch (error) {
        console.error('[handler] Unhandled error:', error);
        return res.status(500).json({ error: error.message });
    }
};
