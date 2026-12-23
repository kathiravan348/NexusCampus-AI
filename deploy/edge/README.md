# Campus server (Edge node)

A small server on the campus that keeps gates, buses, canteen, cards and emergencies working while the internet is away.
It uses the same image as the main server and runs `nexus-edge`. It needs Docker, 1 GB of memory, 20 GB of disk and power
that survives a short cut.

## Before you start

1. **Two names.** Devices keep using the app's usual address, for example `campus.example.org`. On the campus network, let
   your DNS answer that name with the campus server's address. Give the main server a second name that is the same
   everywhere, for example `main.example.org`, with a certificate for it, and let its proxy pass that name to the web
   container. Keep the `Host` header.
2. **A certificate** for `campus.example.org` on the campus server (`tls.crt`, `tls.key`). Browsers need it.
3. **Two places.** The data folder and the key must not lie on the same disk. Whoever has both can read what is kept. Put
   the key on a small second disk or a USB stick inside the locked cabinet. The container's user (10001) must be able to
   write there.

## Join

1. In the app: **Campus servers → Add**. Note the joining code; it is shown once and works for a day.
2. On the campus server:

   ```bash
   docker compose run --rm edge nexus-edge join --hub https://main.example.org
   ```

   Type the code when asked.
3. **Another person** with the right to let servers in approves the request in the app.
4. `docker compose up -d`. After a minute the app shows the server as working.

## What it does

- **With internet** it passes everything on and keeps the answers that the L3 screens need, for each person separately.
- **Without internet** people who signed in through it during the last seven days see those copies, marked "Offline" with
  their age. Gate, bus, canteen, card, headcount, handover and emergency entries, and what its door readers record, are held on its
  disk and sent on, the most
  urgent first, when the line is back. Everyone on the same campus sees held gate, bus and headcount entries at once.
- **Not without internet:** signing in, new visitor passes, and everything outside these screens. Health, counselling,
  fees and messages are never kept here.
- A person's change that the main server refuses appears under **Conflicts**; nothing is thrown away. Of a door reader's
  message, entries that the main server refuses are only counted in this server's log.

## Look after it

- `docker compose exec edge nexus-edge status` tells how many changes wait.
- Update it together with the main server: set `NEXUS_IMAGE_API` to the new release and run `docker compose up -d`.
- **Retire** it in the app when it leaves the campus. At its next contact it deletes everything it kept. If it was stolen,
  retire it at once; without its key disk the data cannot be read.
- Lost the key? Remove the data volume and join again. Changes that still waited are lost.
