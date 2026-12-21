# Live TV test on a real TV (phase 1, step 1)

The **Live TV** sidebar entry currently opens a test screen. It answers the four questions in [phase1-plan.md](phase1-plan.md#1-test-on-the-real-tvs-first-decides-the-design), on the TV itself:

| Button                          | What it tells us                                                                                                                                                   |
| ------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| 1. Reach the provider           | Whether the app can call the Xtream API and download the M3U from the TV (fetch and XMLHttpRequest), how big the channel list is, and the memory used to parse it. |
| 2a / 2b. Play a live channel    | Whether the TV's player starts a live channel as raw MPEG-TS (`.ts`) and as HLS (`.m3u8`). Watch whether picture and sound start, then press Back.                 |
| 3. Read the full guide          | Download time and size of the full XMLTV guide, and time and memory to unzip and read it in 64 KB pieces.                                                          |
| 4. Read the Live TV cloud setup | Whether Brian's Live TV cloud service answers this app with your Nuvio sign-in (`/v1/setup`). Only counts are shown, never the setup.                              |

Results are listed newest first and also written to the log as `[LiveTvProbe] …` lines. The screen never shows logins.

## 1. Provider settings (stay on your computer)

Create `assets/livetv-probe.local.json`. Git ignores it, but it is **packaged into any build made from this folder**, so delete it after testing and never build a release with it present.

```json
{
  "xtream": { "server": "http://provider.example:8080", "username": "…", "password": "…" },
  "m3uUrl": "",
  "xmltvUrl": "",
  "liveStreamId": "",
  "userAgent": ""
}
```

- With an Xtream login, the M3U and guide URLs default to the provider's `get.php` and `xmltv.php`. Set `m3uUrl` or `xmltvUrl` to test other ones.
- `liveStreamId` picks the channel for test 2; it defaults to the first channel from test 1.
- `userAgent` is sent where the platform allows; leave it empty unless the provider needs one.

Test 4 needs a build that can sign in to Nuvio, which means `NUVIO_SUPABASE_URL` and `NUVIO_SUPABASE_ANON_KEY` in `local.properties`.

## 2. Build the packages

```bash
npm ci
npm run package:tizen
npm run package:webos
```

## 3. Install

The command-line mode of [NuvioTV Installer](https://github.com/NuvioMedia/NuvioTVSmart-Installer) installs a local package with `install --file <path>`. It handles Samsung's certificate (a one-time Samsung account sign-in in a browser on the same computer) and LG's developer tools.

- **Samsung:** turn on Developer Mode on the TV (Apps, type `12345`, set the Host PC IP to this computer), then restart the TV.
- **LG:** install the Developer Mode app from the LG Content Store, sign in with an LG developer account, turn Dev Mode Status on, and note the IP and passphrase it shows.

Because this build has its own app IDs, it installs next to official Nuvio and doesn't replace it.

## 4. Run and report

Open **Live TV** in the sidebar and run the buttons in order. Write down, for each TV, the model, year and OS version shown at the top, then each result line. For 2a and 2b, also note whether the picture and sound started, how long it took, and whether it kept playing for a minute.
