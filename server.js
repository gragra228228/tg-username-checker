/**
 * Telegram Username Checker - Monolith Edition
 * Backend: Node.js (Native HTTP)
 * Frontend: Vanilla JS, HTML5, CSS3
 */

const http = require('http');
const url = require('url');

// Конфигурация
const PORT = process.env.PORT || 3000;
const USERNAME_REGEX = /^[a-zA-Z][a-zA-Z0-9_]{4,31}$/;
const CACHE_TTL = 5 * 60 * 1000; // 5 минут
const REQUEST_TIMEOUT = 8000; // 8 секунд

// Встроенный кэш (чтобы не спамить Telegram)
const checkCache = new Map();

// Утилита: задержка (для защиты от спама)
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

// Утилита: парсинг типа аккаунта
function parseAccountType(html) {
    if (html.includes('tgme_page_extra')) {
        const extraMatch = html.match(/tgme_page_extra">([^<]+)</);
        if (extraMatch && extraMatch[1]) {
            const text = extraMatch[1].toLowerCase();
            if (text.includes('subscriber')) return 'Канал';
            if (text.includes('member')) return 'Группа';
            if (text.includes('bot')) return 'Бот';
            return 'Пользователь';
        }
    }
    return 'Пользователь / Бот';
}

// Основной сервер
const server = http.createServer(async (req, res) => {
    const parsedUrl = url.parse(req.url, true);

    // --- API ENDPOINT ---
    if (parsedUrl.pathname === '/api/check') {
        // CORS и заголовки
        res.setHeader('Content-Type', 'application/json; charset=utf-8');
        res.setHeader('Access-Control-Allow-Origin', '*');

        const rawUsername = String(parsedUrl.query.username || '').trim();
        const username = rawUsername.replace(/^@/, '');

        // 1. Валидация
        if (!username) {
            res.writeHead(400);
            return res.end(JSON.stringify({ ok: false, error: 'Введите юзернейм.' }));
        }
        if (!USERNAME_REGEX.test(username)) {
            res.writeHead(400);
            return res.end(JSON.stringify({ 
                ok: false, 
                error: 'Неверный формат. От 5 до 32 символов. Начинается с буквы. Буквы, цифры и _.' 
            }));
        }

        // 2. Проверка кэша
        const cacheKey = username.toLowerCase();
        const cached = checkCache.get(cacheKey);
        if (cached && Date.now() - cached.timestamp < CACHE_TTL) {
            res.writeHead(200);
            return res.end(JSON.stringify({ ok: true, ...cached.data, cached: true }));
        }

        // 3. Запрос к Telegram (с таймаутом)
        try {
            const controller = new AbortController();
            const timeoutId = setTimeout(() => controller.abort(), REQUEST_TIMEOUT);

            const tgResponse = await fetch(`https://t.me/${username}`, {
                headers: {
                    'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
                    'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,image/webp,*/*;q=0.8',
                    'Accept-Language': 'ru-RU,ru;q=0.9,en-US;q=0.8,en;q=0.7',
                    'Cache-Control': 'no-cache',
                    'Pragma': 'no-cache'
                },
                signal: controller.signal
            });

            clearTimeout(timeoutId);
            const html = await tgResponse.text();

            // 4. Обработка блокировок Cloudflare (Telegram часто банит IP серверов)
            if (tgResponse.status === 403 || html.includes('Just a moment...')) {
                res.writeHead(403);
                return res.end(JSON.stringify({ 
                    ok: false, 
                    error: 'Telegram заблокировал запрос с этого IP. Попробуйте позже или используйте VPN.' 
                }));
            }

            if (tgResponse.status === 429) {
                res.writeHead(429);
                return res.end(JSON.stringify({ 
                    ok: false, 
                    error: 'Слишком много запросов. Telegram просит подождать.' 
                }));
            }

            if (tgResponse.status === 404) {
                // Иногда 404 возвращается для реально свободных, но давайте проверим HTML
            }

            // 5. Парсинг результата
            let available = true;
            let type = 'Неизвестно';

            // Если есть классы профиля — ник занят
            if (html.includes('tgme_page_title') || html.includes('tgme_page_extra')) {
                available = false;
                type = parseAccountType(html);
            } 
            // Если страница пустая, но нет ошибки — свободен
            else if (html.includes('tgme_page_action') || html.includes('If you have Telegram')) {
                available = true;
            }

            const resultData = {
                username: username,
                available: available,
                type: available ? null : type,
                status: available ? 'Свободен' : 'Занят',
                checkedAt: new Date().toISOString()
            };

            // Сохраняем в кэш
            checkCache.set(cacheKey, { timestamp: Date.now(), data: resultData });

            res.writeHead(200);
            return res.end(JSON.stringify({ ok: true, ...resultData, cached: false }));

        } catch (error) {
            if (error.name === 'AbortError') {
                res.writeHead(504);
                return res.end(JSON.stringify({ ok: false, error: 'Telegram не ответил вовремя (таймаут).' }));
            }
            
            res.writeHead(500);
            return res.end(JSON.stringify({ ok: false, error: 'Внутренняя ошибка сервера: ' + error.message }));
        }
    }

    // --- FRONTEND (HTML/CSS/JS) ---
    if (parsedUrl.pathname === '/' || parsedUrl.pathname === '/index.html') {
        res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
        
        // Отдаем красивый интерфейс
        return res.end(`
<!DOCTYPE html>
<html lang="ru">
<head>
    <meta charset="UTF-8">
    <meta name="viewport" content="width=device-width, initial-scale=1.0">
    <title>TG Username Checker | Проверка ников</title>
    <link rel="preconnect" href="https://fonts.googleapis.com">
    <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
    <link href="https://fonts.googleapis.com/css2?family=Inter:wght@300;400;600;800&display=swap" rel="stylesheet">
    <style>
        :root {
            --bg-color: #0f172a;
            --card-bg: rgba(30, 41, 59, 0.7);
            --border-color: rgba(255, 255, 255, 0.1);
            --text-main: #f8fafc;
            --text-muted: #94a3b8;
            --primary: #3b82f6;
            --primary-hover: #2563eb;
            --success: #10b981;
            --success-bg: rgba(16, 185, 129, 0.1);
            --danger: #ef4444;
            --danger-bg: rgba(239, 68, 68, 0.1);
            --warning: #f59e0b;
            --warning-bg: rgba(245, 158, 11, 0.1);
        }

        * {
            box-sizing: border-box;
            margin: 0;
            padding: 0;
        }

        body {
            font-family: 'Inter', sans-serif;
            background-color: var(--bg-color);
            background-image: 
                radial-gradient(circle at 15% 50%, rgba(59, 130, 246, 0.15), transparent 25%),
                radial-gradient(circle at 85% 30%, rgba(16, 185, 129, 0.15), transparent 25%);
            color: var(--text-main);
            min-height: 100vh;
            display: flex;
            justify-content: center;
            align-items: center;
            padding: 20px;
        }

        .container {
            width: 100%;
            max-width: 600px;
            animation: fadeIn 0.6s ease-out;
        }

        @keyframes fadeIn {
            from { opacity: 0; transform: translateY(20px); }
            to { opacity: 1; transform: translateY(0); }
        }

        .header {
            text-align: center;
            margin-bottom: 40px;
        }

        .header h1 {
            font-size: 2.5rem;
            font-weight: 800;
            letter-spacing: -1px;
            margin-bottom: 10px;
            background: linear-gradient(135deg, #fff, #94a3b8);
            -webkit-background-clip: text;
            -webkit-text-fill-color: transparent;
        }

        .header p {
            color: var(--text-muted);
            font-size: 1rem;
        }

        .card {
            background: var(--card-bg);
            backdrop-filter: blur(12px);
            -webkit-backdrop-filter: blur(12px);
            border: 1px solid var(--border-color);
            border-radius: 24px;
            padding: 32px;
            box-shadow: 0 25px 50px -12px rgba(0, 0, 0, 0.5);
        }

        .input-group {
            display: flex;
            position: relative;
            margin-bottom: 24px;
        }

        .input-prefix {
            position: absolute;
            left: 20px;
            top: 50%;
            transform: translateY(-50%);
            color: var(--text-muted);
            font-size: 1.2rem;
            font-weight: 600;
        }

        input[type="text"] {
            width: 100%;
            background: rgba(15, 23, 42, 0.6);
            border: 2px solid var(--border-color);
            border-radius: 16px;
            padding: 20px 20px 20px 45px;
            font-size: 1.2rem;
            color: var(--text-main);
            outline: none;
            transition: all 0.3s ease;
            font-family: inherit;
        }

        input[type="text"]:focus {
            border-color: var(--primary);
            box-shadow: 0 0 0 4px rgba(59, 130, 246, 0.1);
        }

        input[type="text"]::placeholder {
            color: #475569;
        }

        .btn-check {
            width: 100%;
            background: var(--primary);
            color: white;
            border: none;
            border-radius: 16px;
            padding: 20px;
            font-size: 1.1rem;
            font-weight: 600;
            cursor: pointer;
            transition: all 0.3s ease;
            display: flex;
            justify-content: center;
            align-items: center;
            gap: 10px;
            font-family: inherit;
        }

        .btn-check:hover:not(:disabled) {
            background: var(--primary-hover);
            transform: translateY(-2px);
            box-shadow: 0 10px 20px -10px var(--primary);
        }

        .btn-check:active:not(:disabled) {
            transform: translateY(0);
        }

        .btn-check:disabled {
            opacity: 0.7;
            cursor: not-allowed;
        }

        .spinner {
            display: none;
            width: 20px;
            height: 20px;
            border: 3px solid rgba(255, 255, 255, 0.3);
            border-radius: 50%;
            border-top-color: white;
            animation: spin 1s linear infinite;
        }

        @keyframes spin {
            to { transform: rotate(360deg); }
        }

        .result-container {
            margin-top: 24px;
            display: none;
            animation: slideUp 0.4s ease-out;
        }

        @keyframes slideUp {
            from { opacity: 0; transform: translateY(10px); }
            to { opacity: 1; transform: translateY(0); }
        }

        .result-card {
            border-radius: 16px;
            padding: 24px;
            display: flex;
            align-items: center;
            gap: 16px;
            border: 1px solid transparent;
        }

        .result-card.success {
            background: var(--success-bg);
            border-color: rgba(16, 185, 129, 0.3);
        }

        .result-card.danger {
            background: var(--danger-bg);
            border-color: rgba(239, 68, 68, 0.3);
        }

        .result-card.warning {
            background: var(--warning-bg);
            border-color: rgba(245, 158, 11, 0.3);
        }

        .result-icon {
            font-size: 2rem;
            display: flex;
            justify-content: center;
            align-items: center;
            width: 48px;
            height: 48px;
            border-radius: 12px;
            flex-shrink: 0;
        }

        .success .result-icon { background: rgba(16, 185, 129, 0.2); color: var(--success); }
        .danger .result-icon { background: rgba(239, 68, 68, 0.2); color: var(--danger); }
        .warning .result-icon { background: rgba(245, 158, 11, 0.2); color: var(--warning); }

        .result-content h3 {
            font-size: 1.2rem;
            margin-bottom: 4px;
        }

        .result-content p {
            font-size: 0.95rem;
            color: var(--text-muted);
        }

        .badge {
            display: inline-block;
            padding: 4px 12px;
            border-radius: 20px;
            font-size: 0.8rem;
            font-weight: 600;
            margin-top: 8px;
        }

        .success .badge { background: var(--success); color: #000; }
        .danger .badge { background: var(--danger); color: #fff; }

        .history {
            margin-top: 32px;
        }

        .history h4 {
            font-size: 0.9rem;
            color: var(--text-muted);
            margin-bottom: 12px;
            text-transform: uppercase;
            letter-spacing: 1px;
        }

        .history-list {
            display: flex;
            flex-wrap: wrap;
            gap: 8px;
        }

        .history-item {
            background: rgba(255, 255, 255, 0.05);
            border: 1px solid var(--border-color);
            padding: 8px 16px;
            border-radius: 8px;
            font-size: 0.9rem;
            cursor: pointer;
            transition: all 0.2s;
        }

        .history-item:hover {
            background: rgba(255, 255, 255, 0.1);
            border-color: var(--text-muted);
        }

        .footer {
            text-align: center;
            margin-top: 40px;
            color: var(--text-muted);
            font-size: 0.85rem;
        }

        @media (max-width: 480px) {
            .header h1 { font-size: 2rem; }
            .card { padding: 24px; }
            input[type="text"] { font-size: 1rem; padding: 16px 16px 16px 40px; }
            .input-prefix { left: 16px; font-size: 1rem; }
            .btn-check { padding: 16px; font-size: 1rem; }
        }
    </style>
</head>
<body>
    <div class="container">
        <div class="header">
            <h1>Telegram Checker</h1>
            <p>Мгновенная проверка занятости юзернейма</p>
        </div>

        <div class="card">
            <form id="checkForm">
                <div class="input-group">
                    <span class="input-prefix">@</span>
                    <input type="text" id="usernameInput" placeholder="username" autocomplete="off" spellcheck="false" maxlength="32">
                </div>
                <button type="submit" class="btn-check" id="submitBtn">
                    <span class="spinner" id="spinner"></span>
                    <span id="btnText">Проверить</span>
                </button>
            </form>

            <div class="result-container" id="resultContainer">
                <div class="result-card" id="resultCard">
                    <div class="result-icon" id="resultIcon"></div>
                    <div class="result-content">
                        <h3 id="resultTitle"></h3>
                        <p id="resultDesc"></p>
                        <span class="badge" id="resultBadge"></span>
                    </div>
                </div>
            </div>

            <div class="history" id="historySection" style="display: none;">
                <h4>Недавние проверки</h4>
                <div class="history-list" id="historyList"></div>
            </div>
        </div>

        <div class="footer">
            Powered by Node.js & Telegram Web
        </div>
    </div>

    <script>
        // DOM Elements
        const form = document.getElementById('checkForm');
        const input = document.getElementById('usernameInput');
        const btn = document.getElementById('submitBtn');
        const spinner = document.getElementById('spinner');
        const btnText = document.getElementById('btnText');
        const resultContainer = document.getElementById('resultContainer');
        const resultCard = document.getElementById('resultCard');
        const resultIcon = document.getElementById('resultIcon');
        const resultTitle = document.getElementById('resultTitle');
        const resultDesc = document.getElementById('resultDesc');
        const resultBadge = document.getElementById('resultBadge');
        const historySection = document.getElementById('historySection');
        const historyList = document.getElementById('historyList');

        // State
        let history = JSON.parse(localStorage.getItem('tg_history') || '[]');

        // Init History
        function renderHistory() {
            if (history.length === 0) {
                historySection.style.display = 'none';
                return;
            }
            historySection.style.display = 'block';
            historyList.innerHTML = history.map(item => 
                `<div class="history-item" onclick="setInput('${item}')">@${item}</div>`
            ).join('');
        }

        window.setInput = (val) => {
            input.value = val;
            form.dispatchEvent(new Event('submit'));
        };

        function addToHistory(username) {
            history = history.filter(h => h !== username);
            history.unshift(username);
            if (history.length > 5) history.pop();
            localStorage.setItem('tg_history', JSON.stringify(history));
            renderHistory();
        }

        // UI States
        function showLoading() {
            btn.disabled = true;
            spinner.style.display = 'block';
            btnText.textContent = 'Проверяем...';
            resultContainer.style.display = 'none';
        }

        function hideLoading() {
            btn.disabled = false;
            spinner.style.display = 'none';
            btnText.textContent = 'Проверить';
        }

        function showResult(type, title, desc, badgeText) {
            resultContainer.style.display = 'block';
            resultCard.className = `result-card ${type}`;
            
            if (type === 'success') {
                resultIcon.innerHTML = '✓';
                resultBadge.style.display = 'none';
            } else if (type === 'danger') {
                resultIcon.innerHTML = '✕';
                resultBadge.style.display = 'inline-block';
                resultBadge.textContent = badgeText;
            } else {
                resultIcon.innerHTML = '!';
                resultBadge.style.display = 'none';
            }

            resultTitle.textContent = title;
            resultDesc.textContent = desc;
        }

        // Form Submit
        form.addEventListener('submit', async (e) => {
            e.preventDefault();
            
            let username = input.value.trim().replace(/^@/, '');
            if (!username) return;

            showLoading();

            try {
                const response = await fetch('/api/check?username=' + encodeURIComponent(username));
                const data = await response.json();

                if (!data.ok) {
                    throw new Error(data.error || 'Ошибка сервера');
                }

                addToHistory(data.username);

                if (data.available) {
                    showResult('success', `@${data.username} свободен`, 'Вы можете зарегистрировать этот юзернейм.', '');
                } else {
                    showResult('danger', `@${data.username} занят`, 'Этот юзернейм уже используется.', data.type);
                }

            } catch (error) {
                showResult('warning', 'Ошибка проверки', error.message, '');
            } finally {
                hideLoading();
            }
        });

        // Init
        renderHistory();
    </script>
</body>
</html>
        `);
        return;
    }

    // --- 404 ---
    res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('404 Not Found');
});

// Запуск сервера
server.listen(PORT, () => {
    console.log(`\n========================================`);
    console.log(`🚀 Сервер запущен!`);
    console.log(`🌍 Порт: ${PORT}`);
    console.log(`========================================\n`);
});
