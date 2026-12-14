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

## Who is ordering (stops jokes from a QR code taken home)
Before ordering, every guest types their first name, family name and phone number, then goes
straight to the menu. No code and no waiter step.
- Staff see the name and number on each order and in "Today" (tap the number to call it), so an
  order from someone playing around at home can be traced back to them.
- The phone remembers the guest's details, so regulars do not retype them.
- A guest's session ends once all their orders are served and paid. It also ends when you press
  "Validate and free" for the table or make a new code for the table, after 2 hours without
  activity, or after 6 hours in total. To order again the guest scans the code again.
- The number is not checked, so a fake one is possible. To check numbers, add the SMS settings below.
- Names and numbers are deleted with the orders, 3 days after the table is closed.
Optional: VISIT_IDLE_MINUTES (default 120) and VISIT_MAX_HOURS (default 6).

## Optional: checking phone numbers by SMS (paid, off for now)
If the SMS settings below are added in Render, after typing their details the guest must also
type a 6-digit code sent by SMS to that number. "No SMS? Ask a waiter" then puts them in the
blue bar on the dashboard, where staff can Allow or Refuse them.
Limits keep the SMS bill safe: 1 code per 45 seconds per phone, 3 codes per number per 30 min,
10 per table per 15 min, 20 per internet address per 15 min, SMS_MAX_PER_HOUR in total (default 60).
A code is valid 10 minutes and allows 5 tries.

What to set up (Twilio, paid):
1. Create an account at twilio.com and upgrade it from the free trial (a trial account only sends
   texts to numbers you have verified yourself). Add credit.
2. In the Twilio Console, Messaging -> Settings -> Geo permissions: tick Algeria (and any other
   country your guests' numbers come from).
3. Get a sender: buy a Twilio phone number that can send SMS, or register an alphanumeric sender ID
   such as DOZA if Twilio allows one for Algeria. Twilio's "SMS guidelines" page for Algeria says
   which senders work there; follow it. Optionally put the sender in a Messaging Service.
4. In Render -> DOZAcofee -> Environment, add:
     TWILIO_ACCOUNT_SID              from the Twilio Console home page (starts with AC)
     TWILIO_AUTH_TOKEN               from the same page (keep it secret)
     TWILIO_FROM                     the sender: the Twilio number in +1... form, or the sender ID
       or, instead of TWILIO_FROM:
     TWILIO_MESSAGING_SERVICE_SID    if you use a Messaging Service (starts with MG)
   Optional: SMS_DEFAULT_COUNTRY (default 213, used when a guest types 05.., 06.., 07..)
             SMS_MAX_PER_HOUR (default 60)
   Saving the variables restarts the service; the QR codes tab then says that phone numbers are
   checked by SMS. Test it with your own phone. If a text does not arrive, Render's Logs show Twilio's
   reason (lines starting with "SMS:").
To stop checking numbers by SMS, delete the TWILIO_ variables.
SMS_TEST_LOG=1 writes codes to the server log instead of sending them: only for testing, never live.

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
