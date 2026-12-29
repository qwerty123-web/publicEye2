# Public Eye

Prepaid auto-rickshaw booking inside Shivamogga: passengers get a fixed-fare e-ticket, scan the auto's QR to check the driver and start the ride, and Traffic Police see drivers, permits, rides and complaints in one place. Hackathon prototype for PS 6. All people, autos and complaints in it are invented samples. It is not an official police service.

## Start it

1. Install **Node.js LTS** from https://nodejs.org (22.13 or newer). Nothing else is needed.
2. Windows: double-click `START-WINDOWS.bat`. Mac or Linux: run `./start-mac-linux.sh`.
3. Open http://localhost:3000.
4. **Phones:** connect them to the same Wi-Fi and open the address shown in the black window. If a phone cannot open it, allow Node.js in the Windows firewall message. College Wi-Fi sometimes blocks this, so use a phone hotspot.

Demo accounts (password `demo123`): passenger 5555500001, driver 5555500002, officer 5555500003, admin 5555500004. The black bar at the top also changes role with one tap.

## 3-minute demo

1. **Passenger:** choose Kuvempu University first. The app refuses it: 27.7 km, and one auto trip can be up to 10 km. Then choose JNN College of Engineering (5.4 km), show the fare breakdown, and tap "Get my auto".
2. **Driver** (another phone or window): the request appears. Accept.
3. **Passenger:** "Scan auto QR". On the scan page choose "A different auto" first, which gives a red warning, then "My auto", which is green. Start the ride.
4. **Driver:** End ride.
5. **Passenger:** "No, asked for more", type a bigger amount, and report it.
6. **Police:** the complaint is on the dashboard with driver, ride and extra amount filled in. Warn the driver.
7. **Passenger:** the complaint now shows Solved. **Admin:** the audit trail shows every step.

To start again: Admin, Accounts, "Start the demo again".

## The brief's 12 deliverables

| Deliverable | Where |
|---|---|
| Working web application | Phone and computer, English and Kannada |
| Driver and vehicle registration | Log in, Register as an auto driver. Officer: Approvals |
| Passenger interface | Book, Stands, Scan, My rides, Report |
| Prepaid booking | Book. The nearest free verified driver is asked first, then the next |
| Fare management | Admin: Fares. Old rates are kept. The longest trip (10 km) is set here too |
| QR verification | Scan, and Officer: Drivers, QR codes |
| Trip management | Driver: Rides now, My rides. Passenger: receipt |
| Police administration | Drivers and autos, Permits, Inspect |
| Grievances | Report, My complaints. Officer: Complaints |
| Monitoring dashboard | Officer: Dashboard |
| Reports | Officer: Reports, with files for Excel |
| Demonstration | Sample Shivamogga data, steps above |

## How it is built

- `public/core.js`: every rule (fares, matching, permissions, complaints, audit). The server runs it, so a phone cannot skip a rule.
- `server.js`: Node.js web server with a SQLite database in `data/`. Live updates use server-sent events. No packages to install.
- `public/`: the screens, in plain JavaScript. Leaflet (map), jsQR (scan) and qrcode-generator are included in `public/vendor`.
- `npm test` checks the rules. `npm run online` makes a copy that runs without a server.

**Security:** passwords are hashed with scrypt, roles are checked on the server for every request, five wrong passwords lock a number for 10 minutes, QR codes hold only a random reference, driver and passenger phone numbers show only during a ride, every police and admin action goes to the audit trail, and the database is copied to `data/backups` each day.

## Not real yet

- **Payment** is a demo. No money moves.
- **Mobile numbers** are not checked by SMS.
- **Officer checks are done by eye.** There is no link to RTO, Sarathi, Vahan or the challan system.
- **Fares** (₹40 for 1.5 km, ₹20 per km, night 1.5 times) come from local news. Confirm them with the transport authority. The admin can change them.
- **The 10 km limit** is this project's own rule, not a quoted regulation. **Permit areas** need the RTO's confirmation. The brief's example trip to Kuvempu University is over the limit, so the app refuses it.
- **Distances** between the listed places are road distances from OpenStreetMap (OSRM, 29 December 2026), not measured on the ground. Those marked "about" are estimates: trips from your own GPS position, and trips to or from Shivappa Nayaka Circle, which that map does not have. Map data © OpenStreetMap contributors.
- **Kannada** should be read once by a Kannada speaker.

## Running it for real

Set `DEMO=0`, `ADMIN_PHONE` and `ADMIN_PASSWORD`, use a new `DATA_DIR`, and put it behind HTTPS (needed for the in-page camera and GPS on phones). Set `PUBLIC_URL` to the site address so that QR stickers point to it. Print stickers only after that.
