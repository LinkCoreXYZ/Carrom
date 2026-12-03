# 🎯 Carrom

**Aim. Flick. Pocket.** A smooth, touch-first Carrom board game that runs in any modern browser, installs like an app and works fully offline.

![Version](https://img.shields.io/badge/version-1.2.0-c0502a)
![License](https://img.shields.io/badge/license-MIT-3a8f55)
![PWA](https://img.shields.io/badge/PWA-installable-5a0fc8)
![Offline](https://img.shields.io/badge/offline-ready-1a7f9f)
![No dependencies](https://img.shields.io/badge/dependencies-none-8a5a2e)
![Platform](https://img.shields.io/badge/platform-WebOS-2a2118)

---

## 🕹️ Game modes

| Mode | What you get |
|------|--------------|
| 🏁 **Classic** | The real thing: 19 coins (9 white, 9 black, 1 red Queen), pocket your own colour |
| 🎉 **Freestyle** | Pocket any coin: White 20, Black 10, Queen 50. First past 160 wins |
| 🤖 **vs Computer** | Easy, Medium or Hard opponent that plans shots with real physics |
| 👥 **Two Players** | Pass-and-play on one device; the board turns to face the shooter |
| 🎱 **Practice** | Clear every coin in as few shots as you can |

## ✨ Features

- 🎨 3 colour themes (Classic, Ocean, Forest) with light, dark and system modes
- 🔊 Synthesised sound effects and calm background music, with separate volumes and vibration
- 📈 Simple score line at the bottom: ⚫ CPU: 0/9  ⚪ Player: 0/9, with Queen status
- 💾 Autosave: **Continue** picks up exactly where you left off
- 📊 Statistics: wins, streaks, coins, queens, fouls and your practice record
- 📱 Phone-first controls that also work with mouse and keyboard
- 📦 No frameworks, no internet needed

## 🎮 How to play

1. Drag the striker sideways along your baseline.
2. Pull back anywhere on the board, like a slingshot, and release to shoot.
3. Pocket your 9 coins and win the red Queen (3 bonus points) before your opponent. (Freestyle: any coin scores, first past 160 wins.)

**Rules in short**

- Pocket your own coin and you shoot again.
- Pocket the striker and it's a foul: you lose your turn and a coin returns to the centre.
- Pocket the Queen, then cover it with one of your own coins on the same or next shot.
- You can't clear your last coin before the Queen has been won.

**Desktop keys:** `←` `→` move striker · `A` `D` aim · `W` `S` power · `Space` shoot · `Esc` pause

## 🧩 Project layout

```
index.html
manifest.json
sw.js
icon-192.png
icon-512.png
css/style.css
js/storage.js   settings, stats, autosave
js/sound.js     effects and music
js/engine.js    physics and rules
js/ai.js        computer opponent
js/render.js    board drawing
js/game.js      turn flow and input
js/ui.js        screens and menus
js/main.js      start-up
```

## 📄 License

Released under the [MIT License](LICENSE).
