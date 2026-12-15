# Inbox Sweep

A personal Chrome extension for cleaning up Gmail:

- **Dashboard**: scan your mail, see who sends the most, and trash a sender's mail in bulk.
- **Unsubscribe**: sends a one-click unsubscribe request when the sender supports it (RFC 8058, e.g. LinkedIn), otherwise opens the sender's unsubscribe link.
- **Auto-delete rules**: create (and remove) real Gmail filters that send mail from a sender, a domain or a subject keyword straight to Trash.
- **In Gmail**: a 🧹 Sweep button lets you tick emails (or open one) and block those senders on the spot.

Everything runs in your browser and talks only to Google's Gmail API. There is no server and no tracking.
Mail is only ever moved to **Trash** (Gmail empties it after 30 days). Nothing is permanently deleted.

## Setup (about 5 minutes, one time)

Gmail permissions are "restricted" by Google, so you run this with your own Google Cloud OAuth client.

1. Go to <https://console.cloud.google.com> and create a project.
2. Enable the **Gmail API** (APIs & Services → Library).
3. Google Auth Platform → set up the consent screen:
   - Personal Gmail account: audience **External**, leave it in *Testing*, and add your own address under **Test users**.
   - Google Workspace account: audience **Internal** (no test users needed).
4. Data Access → add these scopes:
   - `https://www.googleapis.com/auth/gmail.modify`
   - `https://www.googleapis.com/auth/gmail.settings.basic`
5. Clients → Create client → type **Chrome Extension**, Item ID:
   `bghjmmdgfapdomaeioofomjdciagiibg`
   (this ID is fixed by the `key` in `manifest.json`; don't change that line).
6. Put the Client ID in `manifest.json`, replacing `YOUR_CLIENT_ID.apps.googleusercontent.com`.
7. Chrome → `chrome://extensions` → turn on Developer mode → **Load unpacked** → select this folder.
8. Click the toolbar icon and sign in. An "unverified app" warning is normal for your own project: Advanced → Continue.

New clients can take a few minutes (occasionally longer) before Google accepts them.

## Using it

- **Dashboard**: click the toolbar icon → Scan → Unsubscribe / Trash all / Trash + block per sender.
- **In Gmail**: refresh the tab, tick emails or open one, click **🧹 Sweep**, choose an action. Optional: block a whole domain (refused for your own domain and common free-mail domains) or require a subject keyword.
- **Rules tab**: add or remove auto-delete rules (these are ordinary Gmail filters and keep working when Chrome is closed).

## Known limits

- Scans are throttled to stay under Gmail's per-minute quota; large scans take a minute or more and may pause briefly.
- Gmail's page markup is undocumented. If the Sweep button stops detecting selected emails after a Gmail redesign, fix `detect()` in `content.js`.
- With an External app in Testing mode, Google signs you out every 7 days.
- Not affiliated with Google or any commercial inbox-cleaning service.

## Development

`node smoke-test.js` runs a Chrome-free check of the safety rules in `sweep()` (own address, free-mail domains and empty queries are never touched). Mail is trashed or blocked in exactly one place, `sweep()` in `api.js`, which both the dashboard and the in-Gmail button call.

## License

MIT, see `LICENSE`.
