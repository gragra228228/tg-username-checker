const http = require('http');
const url = require('url');

const PORT = process.env.PORT || 3000;
const TOKEN = process.env.TELEGRAM_BOT_TOKEN;

const USERNAME_RE = /^[A-Za-z][A-Za-z0-9_]{4,31}$/;
const cache = new Map();

const server = http.createServer(async (req, res) => {
    const parsedUrl = url.parse(req.url, true);

    if (parsedUrl.pathname === '/api/check') {
        const username = String(parsedUrl.query.username || "").trim().replace(/^@/, "");

        if (!USERNAME_RE.test(username)) {
            res.writeHead(400, {'Content-Type': 'application/json'});
            return res.end(JSON.stringify({ ok: false, error: "Неверный формат" }));
        }

        const key = username.toLowerCase();
        const cached = cache.get(key);
        if (cached && Date.now() - cached.at < 60000) {
            res.writeHead(200, {'Content-Type': 'application/json'});
            return res.end(JSON.stringify(cached.data));
        }

        try {
            const tgRes = await fetch(`https://api.telegram.org/bot${TOKEN}/getChat?chat_id=@${encodeURIComponent(username)}`);
            const tgData = await tgRes.json();

            const out = tgData.ok
                ? { ok: true, username, available: false, status: "занят" }
                : { ok: true, username, available: true, status: "вероятно свободен" };

            cache.set(key, { at: Date.now(), data: out });
            res.writeHead(200, {'Content-Type': 'application/json'});
            return res.end(JSON.stringify(out));
        } catch (e) {
            res.writeHead(500, {'Content-Type': 'application/json'});
            return res.end(JSON.stringify({ ok: false, error: "Ошибка API" }));
        }
    }

    if (parsedUrl.pathname === '/') {
        res.writeHead(200, {'Content-Type': 'text/html; charset=utf-8'});
        return res.end(`
        <!doctype html>
        <html lang="ru">
        <head><meta charset="utf-8" /><title>Проверка юзернейма</title>
        <style>body { font-family: sans-serif; max-width: 500px; margin: 60px auto; text-align: center; }</style></head>
        <body>
          <h2>Свободен ли юзернейм в Telegram?</h2>
          <form id="form">
            <input id="username" placeholder="@username" style="padding:10px; font-size:16px;" />
            <button type="submit" style="padding:10px; font-size:16px; background:#007bff; color:white; border:none;">Проверить</button>
          </form>
          <div id="result" style="margin-top:20px; font-size:18px; font-weight:bold;"></div>
          <script>
            document.getElementById("form").addEventListener("submit", async (e) => {
              e.preventDefault();
              const result = document.getElementById("result");
              result.textContent = "Проверяю...";
              const username = document.getElementById("username").value.trim().replace(/^@/, "");
              if (!username) return;
              const res = await fetch('/api/check?username=' + encodeURIComponent(username));
              const data = await res.json();
              result.textContent = data.ok ? ('@' + data.username + ' — ' + data.status) : 'Ошибка';
              result.style.color = data.available ? "green" : "red";
            });
          </script>
        </body></html>`);
    }
    res.writeHead(404); res.end('Not Found');
});

server.listen(PORT, () => console.log('Server running'));
