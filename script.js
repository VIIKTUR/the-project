document.addEventListener('DOMContentLoaded', () => {
    // Quick auth check layer 2
    const token = localStorage.getItem('fid_token');
    if (!token) return window.location.href = 'index.html';

    const urlInput = document.getElementById('video-url');
    const processBtn = document.getElementById('process-btn');
    const errorContainer = document.getElementById('error-message');
    const outputSection = document.getElementById('output-section');
    const loadingState = document.getElementById('loading-state');
    const resultState = document.getElementById('result-state');
    const platformBadge = document.getElementById('platform-badge');
    
    // Select the elements where the AI results will go
    const transcriptionText = document.querySelector('.transcription-text');

    urlInput.addEventListener('keypress', (e) => {
        if (e.key === 'Enter') {
            e.preventDefault();
            handleProcess();
        }
    });

    processBtn.addEventListener('click', handleProcess);

    // --- Theme Toggle Logic ---
    const themeToggleBtn = document.getElementById('theme-toggle');
    const rootEl = document.documentElement;

    themeToggleBtn.addEventListener('click', () => {
        const currentTheme = rootEl.getAttribute('data-theme');
        if (currentTheme === 'light') {
            rootEl.removeAttribute('data-theme');
            localStorage.setItem('fid_theme', 'dark');
        } else {
            rootEl.setAttribute('data-theme', 'light');
            localStorage.setItem('fid_theme', 'light');
        }
    });

    // --- User Menu & History Logic ---
    const userProfileBtn = document.getElementById('user-profile-btn');
    const dropdownContent = document.getElementById('dropdown-content');
    const emailDisplay = document.getElementById('user-email-display');
    const historyList = document.getElementById('history-list');
    const logoutBtn = document.getElementById('logout-btn');

    userProfileBtn.addEventListener('click', () => {
        dropdownContent.classList.toggle('hidden');
    });

    // Close dropdown on click outside
    document.addEventListener('click', (e) => {
        if (!e.target.closest('.user-menu')) {
            dropdownContent.classList.add('hidden');
        }
    });

    logoutBtn.addEventListener('click', () => {
        localStorage.removeItem('fid_token');
        window.location.href = 'index.html';
    });

    async function loadUserAndHistory() {
        try {
            // Load user profile
            const userRes = await fetch('http://localhost:3000/api/me', {
                headers: { 'x-auth-token': token }
            });
            if (!userRes.ok) throw new Error('Auth failed');
            const userData = await userRes.json();
            emailDisplay.textContent = userData.email;

            // Load history
            await fetchHistory();
        } catch (err) {
            console.error(err);
            localStorage.removeItem('fid_token');
            window.location.href = 'index.html';
        }
    }

    async function fetchHistory() {
        try {
            const res = await fetch('http://localhost:3000/api/history', {
                headers: { 'x-auth-token': token }
            });
            const data = await res.json();
            
            historyList.innerHTML = '';
            if (data.length === 0) {
                historyList.innerHTML = '<div class="history-empty">No previous chats.</div>';
                return;
            }

            data.forEach(item => {
                const dateObj = new Date(item.createdAt);
                const dateTime = `${dateObj.toLocaleDateString()} at ${dateObj.toLocaleTimeString([], {hour: '2-digit', minute:'2-digit'})}`;
                historyList.innerHTML += `
                    <div class="history-item">
                        <div class="h-url" title="${item.url}">${item.url}</div>
                        <div class="h-meta">
                            <span>Analysis processed on: ${dateTime}</span>
                        </div>
                    </div>
                `;
            });
        } catch (err) {
            console.error('Failed to load history', err);
        }
    }

    // Initialize user profile
    loadUserAndHistory();

    // --- Interactive History Logic ---
    historyList.addEventListener('click', (e) => {
        const item = e.target.closest('.history-item');
        if (item) {
            // Get URL string from the clicked block
            const urlText = item.querySelector('.h-url').textContent;
            
            // 1. Paste it into textfield
            urlInput.value = urlText;
            
            // 2. Clear out the previous analysis UI instantly
            errorContainer.classList.add('hidden');
            outputSection.classList.add('hidden');
            resultState.classList.add('hidden');
            loadingState.classList.add('hidden');
            
            // 3. Focus and prep for new analysis
            urlInput.focus();
            
            // Close dropdown manually after selecting an option
            dropdownContent.classList.add('hidden');
        }
    });

    // --- Processing Logic ---
    async function handleProcess() {
        const url = urlInput.value.trim();
        
        // 1. Reset UI States (Section 4.4 & 7.1) [cite: 171, 649]
        errorContainer.classList.add('hidden');
        outputSection.classList.add('hidden');
        resultState.classList.add('hidden');
        loadingState.classList.remove('hidden');

        if (!url) {
            showError('Please enter a valid video URL.');
            return;
        }

        // 2. Platform Validation (Section 4.6) [cite: 255]
        const urlLower = url.toLowerCase();
        const isInstagram = urlLower.includes('instagram.com/reel') || urlLower.includes('instagram.com/p/');
        const isYouTube = urlLower.includes('youtube.com/shorts') || urlLower.includes('youtu.be') || urlLower.includes('youtube.com/watch');

        if (!isInstagram && !isYouTube) {
            showError('Invalid URL. Please paste a valid Instagram Reel or YouTube Shorts URL.');
            loadingState.classList.add('hidden');
            return;
        }

        const platform = isYouTube ? 'YouTube Short' : 'Instagram Reel';
        const badgeClass = isYouTube ? 'badge-youtube' : 'badge-instagram';

        // 3. Prepare UI for "Analyzing" state
        processBtn.disabled = true;
        urlInput.disabled = true;
        const btnText = processBtn.querySelector('.btn-text');
        const originalBtnText = btnText.textContent;
        btnText.textContent = 'Analyzing...';
        outputSection.classList.remove('hidden');

        try {
            // Real API Call to your Node.js Backend integrated with Gemini
            const response = await fetch('http://localhost:3000/api/analyze', {
                method: 'POST',
                headers: { 
                    'Content-Type': 'application/json',
                    'x-auth-token': token
                },
                body: JSON.stringify({ url: url })
            });

            if (!response.ok) {
                const errorData = await response.json().catch(() => ({}));
                throw new Error(errorData.error || 'Analysis failed.');
            }

            const data = await response.json();

            // Post result to history DB
            await fetch('http://localhost:3000/api/history', {
                method: 'POST',
                headers: { 
                    'Content-Type': 'application/json',
                    'x-auth-token': token
                },
                body: JSON.stringify({
                    url: url,
                    platform: platform,
                    credibility: data.verdict,
                    summary: data.summary
                })
            });

            // 5. Update UI with Gemini & Ollama results (Section 4.9) [cite: 276, 281]
            loadingState.classList.add('hidden');
            resultState.classList.remove('hidden');
            
            // Map data to HTML elements using structured JSON response
            if (transcriptionText) {
                transcriptionText.innerHTML = `
                    <div style="margin-bottom: 0.75rem;"><strong>Verdict:</strong> ${data.verdict}</div>
                    <div style="margin-bottom: 0.75rem;"><strong>Fraud Score:</strong> ${data.fraudScore}/100</div>
                    <div><strong>Summary:</strong> ${data.summary}</div>
                `;
            }

            platformBadge.textContent = platform;
            platformBadge.className = `platform-badge ${badgeClass}`;

            // Refresh history list
            await fetchHistory();

        } catch (err) {
            showError(err.message || 'Connection error. Is your backend server running?');
            loadingState.classList.add('hidden');
        } finally {
            processBtn.disabled = false;
            urlInput.disabled = false;
            btnText.textContent = originalBtnText;
        }
    }

    function showError(msg) {
        errorContainer.innerHTML = `
            <svg xmlns="http://www.w3.org/2000/svg" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10"></circle><line x1="12" y1="8" x2="12" y2="12"></line><line x1="12" y1="16" x2="12.01" y2="16"></line></svg>
            <span>${msg}</span>
        `;
        errorContainer.classList.remove('hidden');
        processBtn.disabled = false;
        urlInput.disabled = false;
    }
});