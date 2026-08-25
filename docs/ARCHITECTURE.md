# Architecture

The repository keeps two editable source roots:

- `source/` contains the Electron main, host, coordinator, local-exec, shared,
  and protocol reconstruction.
- `frontend/` contains the React renderer reconstruction.

The upstream 0.18.0 application is an external, checksum-pinned build input.
`npm run bootstrap` extracts its `dist` tree to ignored `src/app/dist`. Build
scripts stage that baseline, compile reviewed source runtimes, overlay eligible
clean outputs, apply the reconstructed updater guard, and pack a new ASAR.

Small manifests remain checked in only where the build consumes them directly.
Large recovery reports, source capsules, rejected candidate evidence, and
screenshots live only in the private forensic history and are not part of this
branch's product tree.

## Fetch Cloud

Fetch iOS talks to this reconstruct over HTTP on port 8787 (`npm run fetch-cloud`).
The harness is original code that implements the Fetch control-plane contract; it
does not vendor Hermes and does not replace the pixel executor with cua.

```text
Fetch iOS
    │  Bearer auth, /v1/sessions, /v1/agents, SSE /turns
    ▼
source/fetch-cloud
    │  one machine, N bots = DISPLAY=:N
    ▼
source/packages/computer-use-exec
    X11 / xdotool / ffmpeg x11grab
```

| Display | VNC | exec | noVNC |
| --- | --- | --- | --- |
| `:1` | 5900 | 14001 | 6080 |
| `:N` | `5900+N` | `14000+N` | 6081 |

Turn events: `message.start`, optional `tool.start` / `tool.complete` for
`computer_use` (`context` JSON `{ action: "watch", display: ":N" }`),
`message.delta`, `message.complete`. `session_id` is the agent id (`agt_…`).
