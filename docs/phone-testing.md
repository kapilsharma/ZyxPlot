# Testing on an Android phone

The phone tests in `tests/e2e/mobile/` use the phone mode of Obsidian on a computer. That mode still shows Obsidian's older phone design. On Android 12 and later, the real app has a different one, with no ☰ menu of Obsidian's own. So check phone changes on a real phone before a release, and don't write instructions for phone users from the phone mode.

Use a spare phone with a test vault, not one with your own notes.

## Set up, once

On the phone:

1. Install Obsidian, and create a vault named `ZyxTestVault` in **device storage** (not app storage), inside `Documents`. Files in app storage can't be copied in from a computer.
2. Install **Zyx Plot** from **Settings → Community plugins**, and turn it on.
3. Open Android's **Settings → About phone → Software information** and tap **Build number** seven times. This turns on **Developer options**.
4. In **Settings → Developer options**, turn on **USB debugging**. On a Samsung phone where it is greyed out, turn off **Auto Blocker** first (**Settings → Security and privacy**).
5. Connect the phone by USB, and tap **Allow** when it asks about USB debugging.

On the computer, install Android's [platform tools](https://developer.android.com/tools/releases/platform-tools), which contain `adb`.

## Each time

The commands are for PowerShell on Windows, run from the repo's folder.

Find the phone's serial number. Its line must end in `device`; `unauthorized` means the phone is waiting for you to tap **Allow**:

```powershell
$adb = "$env:LOCALAPPDATA\Android\Sdk\platform-tools\adb.exe"
& $adb devices
```

Put the serial number in `$phone`. Every command below names it, so nothing goes to another phone that is connected:

```powershell
$phone = "SERIAL"
$plugin = "/sdcard/Documents/ZyxTestVault/.obsidian/plugins/zyx-plot/"
```

Build, copy the plugin to the phone, and restart Obsidian:

```powershell
npm run build
& $adb -s $phone push main.js manifest.json styles.css $plugin
& $adb -s $phone shell am force-stop md.obsidian
& $adb -s $phone shell monkey -p md.obsidian -c android.intent.category.LAUNCHER 1
```

Unlock the phone first, or Obsidian starts behind the lock screen.

## Touch the screen from the computer

Places are in pixels from the top left of the screen; `shell wm size` gives its size.

```powershell
& $adb -s $phone shell input tap 500 1220                   # tap
& $adb -s $phone shell input swipe 800 1400 300 1400 400    # swipe left, in 400 ms
& $adb -s $phone shell input swipe 500 1220 500 1220 900    # long-press: a swipe that stays in place
& $adb -s $phone shell input keyevent KEYCODE_BACK          # Back
```

Take a screenshot (into `/sdcard/`, then copied here, because PowerShell 5 breaks pictures sent with `>`):

```powershell
& $adb -s $phone shell screencap -p /sdcard/screen.png
& $adb -s $phone pull /sdcard/screen.png "$env:TEMP\screen.png"
& $adb -s $phone shell rm /sdcard/screen.png
```

These touches are good for most checks. Try dragging, and anything that depends on how a touch feels, with a finger too. Windows' **Phone Link** also shows the phone's screen and passes on taps, holds and typing, but not swipes.

## Look at the styles and errors

With Obsidian open on the phone, open `chrome://inspect` in Chrome on the computer. Under **Remote Target**, find **Obsidian** and press **inspect**. This opens the developer tools for the phone: the console with its errors, and the styles of anything on the screen.

## What to check

- The board scrolls sideways and up and down, also when the swipe starts on a card.
- A tap on a card opens its note, and **Back** returns to the board.
- A long-press on a card, a row's name and a column's header opens the menu.
- The board's name opens the list of boards, and **☰** the rest of the tabs and tools.
- Each of the other tabs (Characters, Family, Places, Shorts, Settings) fits the width of the screen.
- No errors from Zyx Plot in the console.
