document.addEventListener('DOMContentLoaded', () => {
    // --- DEPLOYMENT CONFIGURATION ---
    // Change this to your live Render URL once deployed! (e.g., 'https://my-backend.onrender.com')
    // Keep it as 'http://127.0.0.1:8000' for local testing on your PC.
    const BACKEND_URL = 'https://web-script-scaraper-for-stock.onrender.com';
    // --------------------------------

    const analyzeBtn = document.getElementById('analyzeBtn');
    const downloadZipBtn = document.getElementById('downloadZipBtn');
    const scriptInput = document.getElementById('scriptInput');
    const resultsSection = document.getElementById('resultsSection');
    const resultsBody = document.getElementById('resultsBody');
    const btnText = analyzeBtn.querySelector('.btn-text');
    const loader = analyzeBtn.querySelector('.loader');

    let allGeneratedAssets = [];

    // SVG Icons
    const dlIcon = `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"></path><polyline points="7 10 12 15 17 10"></polyline><line x1="12" y1="15" x2="12" y2="3"></line></svg>`;

    analyzeBtn.addEventListener('click', () => {
        const scriptContent = scriptInput.value.trim();
        
        if (!scriptContent) {
            alert('Please enter a script to analyze.');
            return;
        }

        allGeneratedAssets = [];
        btnText.textContent = 'Analyzing Scene...';
        loader.classList.remove('hidden');
        analyzeBtn.disabled = true;
        resultsSection.classList.add('hidden');
        resultsBody.innerHTML = '';

        setTimeout(() => {
            processScript(scriptContent);
            
            btnText.textContent = 'Analyze Scene & Discover Media';
            loader.classList.add('hidden');
            analyzeBtn.disabled = false;
            resultsSection.classList.remove('hidden');
        }, 100);
    });

    downloadZipBtn.addEventListener('click', async () => {
        if (allGeneratedAssets.length === 0) return;
        
        const originalText = downloadZipBtn.innerHTML;
        downloadZipBtn.innerHTML = 'Backend Zipping Assets (Please Wait)...';
        downloadZipBtn.disabled = true;

        // Group assets by scene and pick ONLY the best scoring video per scene
        const scenes = [...new Set(allGeneratedAssets.map(a => a.sceneIndex))];
        const assetsToZip = [];
        
        scenes.forEach(sceneIdx => {
            const sceneVideos = allGeneratedAssets.filter(a => a.sceneIndex === sceneIdx && a.isVideo);
            if (sceneVideos.length > 0) {
                sceneVideos.sort((a, b) => b.score - a.score);
                const bestVideo = sceneVideos[0];
                assetsToZip.push({
                    url: bestVideo.url,
                    name: bestVideo.name,
                    folder: `Scene_${sceneIdx + 1}`
                });
            }
        });

        try {
            // Request backend to download and ZIP everything securely
            const response = await fetch(`${BACKEND_URL}/api/download_zip`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ assets: assetsToZip })
            });

            if (response.ok) {
                const blob = await response.blob();
                const downloadUrl = URL.createObjectURL(blob);
                const a = document.createElement('a');
                a.href = downloadUrl;
                a.download = "Cinematic_Assets.zip";
                document.body.appendChild(a);
                a.click();
                document.body.removeChild(a);
                URL.revokeObjectURL(downloadUrl);
            } else {
                alert("Backend ZIP generation failed. Make sure the Python server is running!");
            }
        } catch (e) {
            alert("Backend unreachable! Please run the Python server to download ZIPs.");
        }

        downloadZipBtn.innerHTML = originalText;
        downloadZipBtn.disabled = false;
    });

    async function processScript(script) {
        try {
            const response = await fetch(`${BACKEND_URL}/api/analyze`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ script: script })
            });

            if (response.ok) {
                const data = await response.json();
                data.results.forEach((res, index) => {
                    const stockVideos = res.stockVideos.map(v => createAssetFromUrl(v.name, v.url, true, v.score, v.source, v.quality));
                    const images = res.images.map(img => createAssetFromUrl(img.name, img.url, false, img.score, img.source, img.quality));
                    
                    stockVideos.forEach(v => allGeneratedAssets.push({ ...v, sceneIndex: index }));
                    images.forEach(img => allGeneratedAssets.push({ ...img, sceneIndex: index }));
                    
                    appendResultRow(res.sentence, { keywords: res.keywords, stockVideos, images, ytVideos: res.ytVideos }, index, res.continuity);
                });
                return;
            }
        } catch (e) {
            console.log("Backend not running or unreachable, falling back to mock logic.", e);
            // Quick alert for the user since this is meant to be the production version now
            alert("Backend server not running! Falling back to offline mockup logic. Please start the Python server for real APIs.");
        }

        // Fallback to Mock Logic if backend is not running
        const sentences = script.match(/[^.!?]+[.!?]+/g) || [script];
        let currentContinuity = { lighting: 'Neutral', aesthetic: 'Standard', camera: 'Static' };
        
        sentences.forEach((sentence, index) => {
            const cleanSentence = sentence.trim();
            if (!cleanSentence) return;

            const lower = cleanSentence.toLowerCase();
            if (lower.includes('dark') || lower.includes('night') || lower.includes('war')) currentContinuity.lighting = 'Low-Key Dark';
            if (lower.includes('warm') || lower.includes('family') || lower.includes('sun')) currentContinuity.lighting = 'Warm Golden Hour';
            if (lower.includes('cinematic') || lower.includes('epic')) currentContinuity.aesthetic = 'Cinematic Film';

            const mockData = generateMockData(cleanSentence, index, currentContinuity);
            appendResultRow(cleanSentence, mockData, index, currentContinuity);
        });
    }

    function createAssetFromUrl(name, url, isVideo, score, source, quality, thumbnail) {
        return {
            name: name,
            url: url, 
            thumbnail: thumbnail || "https://via.placeholder.com/150",
            quality: quality || (isVideo ? '1080p' : 'HD'),
            isVideo: isVideo,
            score: score,
            source: source
        };
    }

    function createMockAsset(name, isVideo, score, source) {
        // To prevent "corrupted" errors in media players when testing the offline mockup, 
        // we'll use a valid blank file content type, or explicitly name it .txt to show it's a placeholder.
        const ext = isVideo ? '.txt' : '.txt';
        const mockName = name.replace(/\.(mp4|jpg|png)$/, ext);
        const content = `[MOCKUP PLACEHOLDER] This is a temporary text file because the backend is offline.\nTo download real 1080p MP4s, please start the Python server.`;
        const blob = new Blob([content], { type: 'text/plain' });
        
        return {
            name: mockName,
            url: URL.createObjectURL(blob),
            thumbnail: "https://via.placeholder.com/150",
            quality: isVideo ? '1080p' : 'HD',
            isVideo: isVideo,
            score: score,
            source: source,
            isMock: true
        };
    }

    function generateMockData(sentence, sceneIndex, continuity) {
        const lower = sentence.toLowerCase();
        let keywords = ['cinematic', continuity.aesthetic.toLowerCase()];
        let stockVideos = [];
        let images = [];
        let ytVideos = [];

        let prefix = "generic";
        if (lower.includes('economic') || lower.includes('collapse') || lower.includes('market')) {
            keywords.push('stock market crash', 'people panic');
            prefix = "economy";
            ytVideos = [{ title: 'Wall Street Crash 1929 Archival', link: '#' }];
        } else if (lower.includes('military') || lower.includes('tension') || lower.includes('war')) {
            keywords.push('soldiers marching', 'tanks moving');
            prefix = "military";
            ytVideos = [{ title: 'Military Exercises B-Roll 4K', link: '#' }];
        } else if (lower.includes('family') || lower.includes('warm')) {
            keywords.push('warm family dinner', 'cozy house');
            prefix = "family";
            ytVideos = [{ title: 'Family Lifestyle B-Roll', link: '#' }];
        } else {
            const words = lower.replace(/[^a-z\s]/g, '').split(' ').filter(w => w.length > 4);
            prefix = words[0] || 'cinematic';
            keywords.push(prefix + ' scene');
            ytVideos = [{ title: `Cinematic References for ${prefix}`, link: '#' }];
        }

        stockVideos.push(createMockAsset(`${prefix}_stock_1_1080p.mp4`, true, 95, 'Pexels'));
        stockVideos.push(createMockAsset(`${prefix}_stock_2_1080p.mp4`, true, 82, 'Pixabay'));
        stockVideos.push(createMockAsset(`${prefix}_stock_3_1080p.mp4`, true, 76, 'Pexels'));

        images.push(createMockAsset(`${prefix}_image_1.jpg`, false, 91, 'Pixabay'));
        images.push(createMockAsset(`${prefix}_image_2.jpg`, false, 85, 'Pexels'));

        stockVideos.forEach(v => allGeneratedAssets.push({ ...v, sceneIndex }));
        images.forEach(img => allGeneratedAssets.push({ ...img, sceneIndex }));

        return { keywords, stockVideos, images, ytVideos };
    }

    window.triggerAssetDownload = function(url, filename, isMock) {
        if (isMock || url.startsWith('blob:')) {
            // It's a local mock blob
            const a = document.createElement('a');
            a.href = url;
            a.download = filename;
            document.body.appendChild(a);
            a.click();
            document.body.removeChild(a);
        } else {
            // Hit the backend proxy to download real videos safely
            const proxyUrl = `${BACKEND_URL}/api/proxy_download?url=${encodeURIComponent(url)}&name=${encodeURIComponent(filename)}`;
            window.location.href = proxyUrl;
        }
    };

    function generateAssetHtml(assets) {
        const sorted = [...assets].sort((a, b) => b.score - a.score);
        return sorted.map(asset => `
            <div class="media-item">
                <div class="media-left">
                    <img src="${asset.thumbnail}" class="media-thumb" alt="Preview">
                    <div class="media-info">
                        <span class="media-name">${asset.name}</span>
                        <span class="media-meta">
                            <span style="color:#ffb703;">★ ${asset.score}</span> | 
                            <span>${asset.source}</span> | 
                            <span style="color:#4caf50;">${asset.quality}</span>
                        </span>
                    </div>
                </div>
                <button class="dl-btn-small" onclick="triggerAssetDownload('${asset.url}', '${asset.name}', ${asset.isMock || false})" title="Download ${asset.name}">
                    ${dlIcon}
                </button>
            </div>
        `).join('');
    }

    function appendResultRow(sentence, data, index, continuity) {
        const tr = document.createElement('tr');
        tr.style.animationDelay = `${index * 0.15}s`;

        const keywordsHtml = data.keywords.map(k => `<span class="keyword-tag">${k}</span>`).join('');
        const stockHtml = generateAssetHtml(data.stockVideos);
        const imagesHtml = generateAssetHtml(data.images);
        
        const ytHtml = data.ytVideos.map(vid => 
            `<div style="margin-bottom: 0.5rem;">
                <a href="${vid.link}" target="_blank" class="media-name" style="color: #3a7bd5; text-decoration: none;">${vid.title} ↗</a>
                <span class="yt-meta">YouTube Ref</span>
            </div>
            <div style="margin-top: 10px; font-size: 0.75rem; color: #888; border-top: 1px dashed rgba(255,255,255,0.1); padding-top: 5px;">
                <strong>Continuity:</strong><br>
                ${continuity.lighting}
            </div>`
        ).join('');

        tr.innerHTML = `
            <td class="script-line">"${sentence}"</td>
            <td>${keywordsHtml}</td>
            <td>${stockHtml}</td>
            <td>${imagesHtml}</td>
            <td>${ytHtml}</td>
        `;

        resultsBody.appendChild(tr);
    }
});
