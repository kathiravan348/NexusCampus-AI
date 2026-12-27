# Tests that wait for real devices

> Two tasks stay open after Stage 10 (D353, D354). Both are proven with simulated devices only. **Do not rely on cameras, readers or
> trackers in a real school before their test has passed.** To start one: open a task under the same number, follow the steps and fill in the
> results table there. A fault that is found becomes a task of its own.

| Task | What | Proven so far | Steps |
|---|---|---|---|
| **NEX-871**, part 2 | Camera privacy and security check (M92) with a real recorder and two cameras, about two hours | Security review, access test, one camera day with a pretend recorder and video server | [STAGE-10-DEVICE-TEST.md](STAGE-10-DEVICE-TEST.md) |
| **NEX-883** | Attendance reader (M80) and bus tracker or GPS company (M52), about two hours; and a map file for the region | The whole path with signed simulated devices | [STAGE-9-DEVICE-TEST.md](STAGE-9-DEVICE-TEST.md) |

Both need a security pass by the reviewer.

## Before buying

- **Recorder:** supports ONVIF and can have an account that may only look.
- **Cameras:** can send H.264. With H.265 only there is no live picture.
- **Reader and tracker:** the maker's software can send its records to an address we choose, and the format is described and free to
  use. Fingerprints and faces must stay inside the reader. Most devices do not speak our signed format, so each model needs a small
  translator, a task of its own. Tell the planner the model before buying.
- **Map file:** one PMTiles file for the region, see `deploy/compose/README.md`, "Map data".

## Look at these first

- **Recorder:** the order of its channels, the source id of its recordings, and the events it sends at once. These follow the official
  documents only.
- **Reader and tracker:** the clock. A message more than 5 minutes ahead is refused.
- Also open for cameras: the legal check for each country ([checklist](OWNER-CHECKLIST.md)). Classrooms stay locked until a school confirms.
