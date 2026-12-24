# Windows Guide: Running the Mobile App on an Android Phone via USB

This guide shows the Windows PowerShell commands to run the Flutter patient app on a physical Android phone over USB debugging.

---

## Step 1: Configure `mobile/config.json`

Copy `mobile/config.example.json` to `mobile/config.json` and fill in your **own** Supabase project URL and publishable/anon key:

```json
{
  "SUPABASE_URL": "https://YOUR_PROJECT.supabase.co",
  "SUPABASE_PUBLISHABLE_KEY": "YOUR_SUPABASE_PUBLISHABLE_OR_LEGACY_ANON_KEY",
  "API_BASE_URL": "http://127.0.0.1:4000"
}
```

- **Physical phone over USB (`adb reverse`)**: keep `"http://127.0.0.1:4000"`.
- **Android Emulator**: use `"http://10.0.2.2:4000"`.
- **Same Wi-Fi network (without USB cable)**: use `"http://<YOUR_PC_LAN_IP>:4000"`.

---

## Step 2: Start the Single-Node Backend API

From the repo root in PowerShell (the Community Identity, Safety, and background sweeper services run automatically inside the main Node.js API when configured in `server\.env`):

```powershell
cd server
$env:NODE_ENV="development"
$env:COMMUNITY_LLM_BYPASS="true"
npm run dev
```

*(Or run `.\start-all.ps1 -CoreOnly` from the repo root.)*

---

## Step 3: Forward Port 4000 Over USB

Enable **Developer Options → USB Debugging** on your phone, connect it with a USB cable, and make sure the phone has internet access (for Supabase).

```powershell
adb devices
adb reverse tcp:4000 tcp:4000
adb reverse --list
```

If more than one device/emulator is attached, pass `-s <DEVICE_ID>`:

```powershell
adb -s <DEVICE_ID> reverse tcp:4000 tcp:4000
```

---

## Step 4: Run the Flutter App

In a second PowerShell window:

```powershell
cd mobile
flutter pub get
flutter run --dart-define-from-file=config.json
```

*(Pass `-d <DEVICE_ID>` if more than one device is connected.)*

---

## Troubleshooting

- **"Check your internet connection and try again"**:
  1. Ensure the phone has Wi-Fi or mobile data enabled (needed for Supabase).
  2. Re-run `adb reverse tcp:4000 tcp:4000` (it resets when you unplug the cable).
  3. Confirm `mobile/config.json` uses `"http://127.0.0.1:4000"`.
- **"more than one device/emulator"**: pass `-d <DEVICE_ID>` to `flutter run` and `-s <DEVICE_ID>` to `adb`, or close the emulator.
