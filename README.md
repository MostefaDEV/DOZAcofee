# Doza Coffee - QR table ordering

Guests scan the QR code on their table, order from their phone, and you see the order live on the owner dashboard.
No dependencies: you only need Node.js 18 or newer (https://nodejs.org).

## Run it
    node server.js

First start prints your owner password ONCE. Write it down. To choose your own:
    OWNER_PASSWORD=mysecret node server.js        (Windows PowerShell: $env:OWNER_PASSWORD="mysecret"; node server.js)
Other settings: PORT (default 3000), TABLES (default 12).

## Print the QR codes
1. Open http://localhost:3000/owner on the computer running the server and sign in.
2. Go to the "QR codes" tab.
3. Make sure the address in the box is one that guests' phones can reach (see below), then click "Print all QR codes".
4. Cut out the cards and put one on each table.
If you later change the address (new website, new Wi-Fi), print the codes again.

## Where it must run so phones can reach it
A. In the shop (free): run it on a laptop or mini PC that stays on and is connected to the shop Wi-Fi.
   In the QR tab choose the "Use http://192.168.x.x:3000" button. Guests must be on the shop Wi-Fi to order.
   Give the computer a fixed address in your router settings so the QR codes never break.
B. Online (works on mobile data too): put this folder on any Node host (Render, Railway, Fly.io, a VPS...).
   Start command: node server.js   Health check path: /healthz
   Set these environment variables:
     OWNER_PASSWORD   your dashboard password
     TOKEN_SECRET     any long random text. Keep it forever: it is what makes the printed
                      QR codes keep working after a redeploy, even if the host wipes the disk.
     TRUST_PROXY      1   (when the host puts a proxy in front, which they all do)
     DATA_FILE        a path on a persistent disk if you have one, e.g. /data/data.json
   render.yaml and Dockerfile are included if your host can use them.
   Then open https://your-site/owner, set the address in the QR tab to https://your-site, and print.

## Daily use
Orders appear in "Orders" with a sound. Start preparing -> Mark ready -> Delivered to table.
In "Tables", when a table has been served and the guests leave, press "Validate and free" to reset it.
"Menu" lets you mark items sold out. To change items, prices or options, edit menu.json and restart.
A lost or leaked QR code can be replaced with "New code for this table".

## Changing the branding
The shop name, tagline, currency and the whole menu live in menu.json.
Prices are plain numbers. "currency" is the symbol, "currencyAfter": true puts it after the number
(350 DA), and "locale" sets the digit grouping (fr-DZ gives 1 250, en-US gives 1,250). The logo is public/logo.png
(a square image with a transparent background works best). Restart the server after changing menu.json.

## Security notes
- Guests can only place orders and see their own table's orders. Everything else needs the owner password.
- Prices are calculated on the server, not trusted from the phone.
- Use https if hosted online. Back up data.json if you want to keep order history.
