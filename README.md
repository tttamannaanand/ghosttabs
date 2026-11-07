# Ghost Tabs 👻

**Tabs you ignore slowly fade, then become ghosts.** Bring any of them back from the graveyard with one click.

- **Fading:** after 30 minutes unseen, a tab's icon starts going grey and see-through, in three steps, with a small marker in its title (`·`, `◌`, `◌◌`). Look at it and it's instantly back to full colour.
- **Ghosting:** after 3 hours it becomes a ghost: saved to the graveyard and closed, so Chrome gets its memory back. Or choose **sleep mode** to keep the tab and just free its memory.
- **Never touched:** the tab you're on, pinned tabs, tabs playing sound, tabs you protect with the 🛡 button, and sites on your "always keep" list.
- **The graveyard:** every ghost grouped by day, searchable, with one-click restore (or restore a whole day). Stats on how many tabs you've laid to rest and roughly how much memory that freed.
- **Unfinished business:** pages you keep opening and ghosting. *"Opened 9 times, ghosted 4. Maybe it's time to let go."*
- **Shortcut:** <kbd>⌥</kbd> <kbd>⇧</kbd> <kbd>G</kbd> (Alt+Shift+G) ghosts the current tab.

## Install

1. Download or clone this repo.
2. Open `chrome://extensions` and switch on **Developer mode** (top right).
3. Click **Load unpacked** and choose this folder.
4. Pin the ghost to your toolbar.

Everything stays on your computer. No accounts, no servers, no tracking.

## How it works

`src/background.js` checks every minute how long each tab has gone unseen. Fading favicons are made by drawing the page's own favicon onto a canvas with a grey filter and lower opacity, then swapping it into the page. `src/core.js` holds the pure logic (stages, protection rules, stats) and is tested with `node --test`.

## Permissions

| Permission | Why |
|---|---|
| tabs | see your tabs and close or restore them |
| scripting + all sites | swap a tab's favicon and title while it fades |
| favicon | show site icons in the popup and graveyard |
| storage, alarms | remember ghosts and check tabs once a minute |

The "memory freed" number is a rough estimate (about 90 MB per tab); real usage varies a lot by site.
