const http = require('http');
const url = require('url');

const PORT = process.env.PORT || 3000;
const USERNAME_RE = /^[a-zA-Z][a-zA-Z0-9_]{4,31}$/;

// Встроенный кэш, чтобы Telegram не забанил сервер за спам
const cache = new Map();
const CACHE_TTL = 5 * 60 * 1000; 

const server = http.createServer(async (req, res) => {
    const parsedUrl = url.parse(req.url, true);

    // API для проверки
    if (parsedUrl.pathname === '/api/check') {
        const username = String(parsedUrl.query.username || "").trim().replace(/^@/, "");

        if (!USERNAME_RE.test(username)) {
            res.writeHead(400, {'Content-Type': 'application/json'});
            return res.end(JSON.stringify({ ok: false, error: "Неверный формат. От 5 до 32 символов, начинается с буквы." }));
        }

        const cachedData = cache.get(username.toLowerCase());
        if (cachedData && Date.now() - cachedData.time < CACHE_TTL) {
            res.writeHead(200, {'Content-Type': 'application/json'});
            return res.end(JSON.stringify(cachedData.data));
        }

        try {
            // Идём напрямую на сайт t.me, притворяясь браузером
            const tgRes = await fetch(`https://t.me/${username}`, {
                headers: {
                    'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
                    'Accept-Language': 'ru-RU,ru;q=0.9,en-US;q=0.8'
                }
            });

            const html = await tgRes.text();
            let available = true;
            let status = "свободен";
            let type = "неизвестно";

            // Если на странице есть эти классы, значит аккаунт существует
            if (html.includes('tgme_page_title') || html.includes('tgme_page_extra')) {
                available = false;
                status = "занят";
                if (html.includes('subscribers')) type = "канал";
                else if (html.includes('members')) type = "группа";
                else type = "пользователь / бот";
            } else if (html.includes('tgme_page_action') || tgRes.status === 429) {
                res.writeHead(429, {'Content-Type': 'application/json'});
                return res.end(JSON.stringify({ ok: false, error: "Telegram временно ограничил запросы. Подожди пару минут." }));
            }

            const result = { ok: true, username, available, status, type };
            cache.set(username.toLowerCase(), { time: Date.now(), data: result });

            res.writeHead(200, {'Content-Type': 'application/json'});
            return res.end(JSON.stringify(result));

        } catch (error) {
            res.writeHead(500, {'Content-Type': 'application/json'});
            return res.end(JSON.stringify({ ok: false, error: "Ошибка запроса. Попробуй позже." }));
        }
    }

    // Сам сайт (HTML + CSS + JS) прямо в коде
    if (parsedUrl.pathname === '/') {
        res.writeHead(200, {'Content-Type': 'text/html; charset=utf-8'});
        return res.end(`
            <!doctype html>
            <html lang="ru">
            <head>
              <meta charset="utf-8" />
              <meta name="viewport" content="width=device-width, initial-scale=1" />
              <title>Чекер Telegram</title>
              <style>
                * { box-sizing: border-box; }
                body { font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif; background: #f0f2f5; display: flex; justify-content: center; align-items: center; min-height: 100vh; margin: 0; }
                .card { background: white; padding: 40px; border-radius: 16px; box-shadow: 0 10px 25px rgba(0,0,0,0.05); width: 100%; max-width: 450px; text-align: center; }
                h1 { margin-top: 0; font-size: 24px; }
                .input-group { display: flex; gap: 10px; margin-top: 20px; }
                input { flex: 1; padding: 14px; font-size: 16px; border: 1px solid #ccc; border-radius: 8px; outline: none; }
                input:focus { border-color: #007bff; }
                button { padding: 14px 20px; font-size: 16px; font-weight: bold; cursor: pointer; background: #007bff; color: white; border: none; border-radius: 8px; }
                button:disabled { background: #a0c4ff; }
                .result { margin-top: 30px; padding: 20px; border-radius: 8px; font-size: 18px; font-weight: bold; display: none; }
                .result.free { background: #e6ffed; color: #087f23; border: 1px solid #087f23; display: block; }
                .result.busy { background: #ffe6e6; color: #b00020; border: 1px solid #b00020; display: block; }
                .result.error { background: #fff3cd; color: #856404; border: 1px solid #ffeeba; display: block; }
                .subtext { font-size: 14px; font-weight: normal; margin-top: 5px; opacity: 0.8; }
              </style>
            </head>
            <body>
              <div class="card">
                <h1>Чекер юзернеймов Telegram</h1>
                <form id="form">
                  <div class="input-group">
                    <input id="username" placeholder="username или @username" autocomplete="off" />
                    <button type="submit" id="btn">Проверить</button>
                  </div>
                </form>
                <div id="result" class="result"></div>
              </div>
              <script>
                document.getElementById("form").addEventListener("submit", async (e) => {
                  e.preventDefault();
                  const input = document.getElementById("username");
                  const btn = document.getElementById("btn");
                  const result = document.getElementById("result");
                  
                  const username = input.value.trim().replace(/^@/, "");
                  if (!username) return;

                  result.className = "result";
                  result.style.display = "none";
                  btn.disabled = true;
                  btn.textContent = "Ждём...";

                  try {
                    const res = await fetch('/api/check?username=' + encodeURIComponent(username));
                    const data = await res.json();

                    if (!data.ok) {
                      result.className = "result error";
                      result.innerHTML = data.error;
                    } else if (data.available) {
                      result.className = "result free";
                      result.innerHTML = '@' + data.username + ' — <strong>Свободен</strong>';
                    } else {
                      result.className = "result busy";
                      result.innerHTML = '@' + data.username + ' — <strong>Занят</strong><div class="subtext">Тип: ' + data.type + '</div>';
                    }
                  } catch (err) {
                    result.className = "result error";
                    result.innerHTML = "Ошибка сети.";
                  } finally {
                    btn.disabled = false;
                    btn.textContent = "Проверить";
                  }
                });
              </script>
            </body>
            </html>
        `);
    }

    res.writeHead(404);
    res.end('Not Found');
});

server.listen(PORT, () => console.log('Сервер запущен на порту ' + PORT));
