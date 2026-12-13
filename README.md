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

## Putting it online free (Render)
1. github.com -> New repository -> name it doza-coffee -> Private -> Create.
2. On the empty repo page click "uploading an existing file" and drag in the CONTENTS of this
   folder (server.js, menu.json, package.json, render.yaml, public, vendor). Commit.
   server.js must appear in the repo's top-level file list. If it ended up one folder deeper,
   do not re-upload: in Render set Root Directory to that folder name instead.
3. render.com -> sign up with GitHub -> New -> Web Service -> pick the repo.
4. Language Node. Build Command empty (or "npm install", there are no dependencies).
   Start Command: node server.js . Instance Type: Free.
5. Environment variables: OWNER_PASSWORD (your choice) and TOKEN_SECRET (long random text,
   never change it). TRUST_PROXY = 1 .
6. Create Web Service. When it says Live, open https://YOUR-ADDRESS/healthz : it should print
   {"ok":true}. Then go to /owner , sign in, QR codes tab, put https://YOUR-ADDRESS in the box
   and print.
Free tier: sleeps after 15 min idle (first scan then waits ~1 min) and forgets orders in progress
when it sleeps. The QR codes and your password survive because they come from the variables above.
Render's Starter plan removes the sleep; it is a dropdown on the same service, no reprinting.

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
Guests add items, then tap the black "Confirm order" bar at the bottom, choose "Pay now" or
"Pay at the end", and send. Orders appear in "Orders" with a sound. Start preparing -> Mark ready ->
Delivered to table. Each order shows how the guest will pay: "PAY NOW: collect payment" means a waiter
should take the money right away. Press "Mark paid" when you get the money.
"Reject" removes a new order (for example when nobody is sitting at that table).
"NEW PHONE" marks the first order from a phone that just scanned the code: glance at the table.
In "Tables" you see what each table still owes. When the guests leave, press "Mark all paid" if they
paid, then "Validate and free". If they did not pay, freeing the table asks you to confirm, and the
amount is recorded under "left without paying" in "Today".
"Menu" has a search box and the same categories as the guest menu. Mark items sold out there.
To change items, prices or options, edit menu.json and restart.
A lost or leaked QR code can be replaced with "New code for this table".

## Stopping orders from outside the shop (QR code taken home)
Each phone that scans a table's code gets a "visit". The visit ends, and the phone can no longer
order, call the waiter or see the table's orders, when you press "Validate and free" for that table,
when you make a new code for the table, after 2 hours without activity, or after 6 hours in total.
To order again, guests have to scan the code again.
For stronger protection, turn on "Only accept orders from inside the shop" in the QR codes tab:
stand in the shop, press "Set shop location to where I am now", then "Turn on". Phones then have to
share their location and be within the distance you chose to start ordering. Location needs an
https address, so use it when the site is online (Render). In Wi-Fi mode (http://192.168...) guests
have to be on the shop Wi-Fi anyway.
On Render's free plan this setting is lost when the service sleeps. To keep it, add these environment
variables: SHOP_LOCATION = latitude,longitude (e.g. 36.75012,3.05874) and SHOP_RADIUS_M = 120.
Optional: VISIT_IDLE_MINUTES (default 120) and VISIT_MAX_HOURS (default 6).

## Changing the branding
The shop name, tagline, currency and the whole menu live in menu.json.
Prices are plain numbers. "currency" is the symbol, "currencyAfter": true puts it after the number
(350 DA), and "locale" sets the digit grouping (fr-DZ gives 1 250, en-US gives 1,250). Item photos are in public/img/ and each item's "img" field in menu.json names one
(leave it out and the item shows without a photo). The logo is public/logo.png
(a square image with a transparent background works best). Restart the server after changing menu.json.

## Security notes
- Guests can only place orders and see their own table's orders. Everything else needs the owner password.
- Prices are calculated on the server, not trusted from the phone.
- Use https if hosted online. Back up data.json if you want to keep order history.
