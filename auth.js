document.addEventListener('DOMContentLoaded', () => {
    // --- Theme Toggle Logic ---
    const themeToggleBtn = document.getElementById('theme-toggle');
    if (themeToggleBtn) {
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
    }

    // If already logged in, redirect to dashboard
    if (localStorage.getItem('fid_token')) {
        window.location.href = 'dashboard.html';
    }

    const tabLogin = document.getElementById('tab-login');
    const tabSignup = document.getElementById('tab-signup');
    const formLogin = document.getElementById('login-form');
    const formSignup = document.getElementById('signup-form');

    // Tab switching
    tabLogin.addEventListener('click', () => {
        tabLogin.classList.add('active');
        tabSignup.classList.remove('active');
        formLogin.classList.add('active');
        formSignup.classList.remove('active');
    });

    tabSignup.addEventListener('click', () => {
        tabSignup.classList.add('active');
        tabLogin.classList.remove('active');
        formSignup.classList.add('active');
        formLogin.classList.remove('active');
    });

    // Login Submission
    formLogin.addEventListener('submit', async (e) => {
        e.preventDefault();
        const email = document.getElementById('login-email').value;
        const password = document.getElementById('login-password').value;
        const errorEl = document.getElementById('login-error');
        
        try {
            const res = await fetch('http://localhost:3000/api/login', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ email, password })
            });
            const data = await res.json();
            
            if (!res.ok) {
                errorEl.textContent = data.message || 'Login failed';
                errorEl.style.display = 'block';
            } else {
                // Success
                localStorage.setItem('fid_token', data.token);
                window.location.href = 'dashboard.html';
            }
        } catch (err) {
            errorEl.textContent = 'Server error. Try again.';
            errorEl.style.display = 'block';
        }
    });

    // Signup Submission
    formSignup.addEventListener('submit', async (e) => {
        e.preventDefault();
        const email = document.getElementById('signup-email').value;
        const password = document.getElementById('signup-password').value;
        const errorEl = document.getElementById('signup-error');
        const successEl = document.getElementById('signup-success');
        
        errorEl.style.display = 'none';
        successEl.style.display = 'none';

        try {
            const res = await fetch('http://localhost:3000/api/signup', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ email, password })
            });
            const data = await res.json();
            
            if (!res.ok) {
                errorEl.textContent = data.message || 'Signup failed';
                errorEl.style.display = 'block';
            } else {
                successEl.style.display = 'block';
                formSignup.reset();
                // Optionally auto-switch to login tab
                setTimeout(() => {
                    tabLogin.click();
                }, 1500);
            }
        } catch (err) {
            errorEl.textContent = 'Server error. Try again.';
            errorEl.style.display = 'block';
        }
    });
});
