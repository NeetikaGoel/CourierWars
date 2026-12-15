# How to run Courier War

There is one run file per system, in the repository root:

| System | Run file | Quickest way to run it |
| --- | --- | --- |
| Windows | [`run-windows.cmd`](run-windows.cmd) | Double-click it in **File Explorer**, or type `.\run-windows.cmd` in PowerShell / Command Prompt |
| Windows, in Git Bash | same file | `./run-windows.cmd`, or `bash run-linux.sh` (does exactly the same) |
| Linux / macOS | [`run-linux.sh`](run-linux.sh) | `bash run-linux.sh` |

**In VS Code**, double-clicking a file only opens it for editing. To run it, open the terminal with **Ctrl+`** (Terminal → New Terminal) and type `.\run-windows.cmd` (PowerShell) or `bash run-linux.sh` (Git Bash).

With no extra word, both files start the whole game. Add one word to do something else:

| Command (Windows) | Command (Linux / macOS) | What it does |
| --- | --- | --- |
| `.\run-windows.cmd` | `bash run-linux.sh` | Start the game (database check, cache server, API and website) |
| `.\run-windows.cmd check` | `bash run-linux.sh check` | Check that the database, cache server, API and website all answer |
| `.\run-windows.cmd test` | `bash run-linux.sh test` | Run the frontend tests, the type check and build, and the backend tests |
| `.\run-windows.cmd screenshots` | `bash run-linux.sh screenshots` | Play two bot matches and refresh the README screenshots (the game must already be running) |
| `.\run-windows.cmd stop-cache` | `bash run-linux.sh stop-cache` | Stop the background cache server |
| `.\run-windows.cmd help` | `bash run-linux.sh help` | List these commands |

## Windows, step by step

1. **Install once:**
   - [Git for Windows](https://git-scm.com/download/win), which includes Git Bash; the run file uses it.
   - PHP 8 or newer, with the `mysqli` extension turned on in `php.ini`.
   - [Node.js](https://nodejs.org/) 22 or newer.
   - MySQL 8, installed as a Windows service.
   - Check that `php` and `node` work in a new terminal.
2. **Get the code**, if you do not have it yet:

   ```powershell
   git clone https://github.com/NeetikaGoel/CourierWars.git
   cd CourierWars
   ```

3. **Run the file.** Either:
   - double-click `run-windows.cmd` in File Explorer, or
   - open PowerShell or Command Prompt in the project folder and type:

   ```powershell
   .\run-windows.cmd
   ```

4. **First run only:** Notepad opens `courier-war-game\.env`. Type your MySQL password between the quotes on the line `DB_PASSWORD=''`, save, and close Notepad; the start continues by itself. This file stays on your computer and is never committed.
5. **If a port is busy**, the run tells you which program is using it and asks `Stop it and continue? [y/N]`. Type `y` and Enter to stop that program and carry on. Press Enter (or `n`) to stop the run without changing anything. This usually happens when the game is already running in another window.
6. **Wait** for `Open http://127.0.0.1:5173/` in the window. The browser opens the game. Keep the window open while you play.
7. **Stop** with **Ctrl+C** in that window (answer `Y` if asked "Terminate batch job?").

## Linux / macOS, step by step

1. **Get the code**, if you do not have it yet:

   ```bash
   git clone https://github.com/NeetikaGoel/CourierWars.git
   cd CourierWars
   ```

2. **Run the file:**

   ```bash
   bash run-linux.sh
   ```

   To run it as `./run-linux.sh` instead, make it executable once with `chmod +x run-linux.sh`.

3. **First run only:**
   - The script asks for a MySQL password; the typing is hidden. Press Enter for none. It is saved in `courier-war-game/.env`, which is never committed.
   - If PHP, Node.js or MySQL/MariaDB are missing, the script lists them and offers to install them (Fedora, Ubuntu/Debian, Arch, or Homebrew on macOS). This step needs `sudo`.
   - On a new database server, the installer sets the `root` account to the password you typed.
4. **If a port is busy**, it shows the program using it and asks `Stop it and continue? [y/N]`: `y` stops that program and continues, Enter or `n` stops the run and changes nothing.
5. **Wait** for `Open http://127.0.0.1:5173/`. The browser usually opens by itself; if not, open that address. Keep the terminal open while you play.
6. **Stop** with **Ctrl+C**.

## Play a match

1. Open the game in two browser windows: a normal one and a private/incognito one, so each has its own login.
2. In each window, choose **Play as Guest** (or register), type a name and continue.
3. Pick **Courier** in one window and **Saboteur** in the other, choose the **same difficulty** in both, and press **Start Match**.
4. After the 5-second countdown:
   - **Courier:** arrow keys to walk, **Q / W / E** for abilities.
   - **Saboteur:** **1–5** to pick a hurdle, then click a road; **Esc** clears the selection.
   - Both: **C** recentres the camera.

To play on two computers on the same network, see the note on `--host 0.0.0.0` in [docs/development-and-testing.md](docs/development-and-testing.md).

## If something does not work

1. Run the check command (`.\run-windows.cmd check` or `bash run-linux.sh check`). It shows which part is down.
2. Look that part up in the table in [docs/run-and-check.md](docs/run-and-check.md#if-something-fails).

Common cases:

| What you see | Fix |
| --- | --- |
| `Port 8000 (or 5173) is needed ... Stop it and continue? [y/N]` | Another copy of the game (or another program) is using the port. Answer `y` to stop it and start fresh, or `n` and use the copy that is already running. Only the IPv4 address `127.0.0.1` is checked, so a different app on `[::1]:5173` is left alone. |
| Database check fails, or "MySQL login failed" | Fix `DB_PASSWORD` in `courier-war-game/.env`, and make sure the MySQL service is running. On Windows: Win+R → `services.msc` → MySQL → Start. |
| "Git Bash was not found" (Windows) | Install Git for Windows, then run the file again. |
| Two windows never find each other in matchmaking | Both must pick the same difficulty, and the roles must fit together: Courier with Saboteur, or Any with either. |
