<p align="center">
  <img src="build/icon.png" width="96" alt="">
</p>

<h1 align="center">BrickSlicer</h1>

<p align="center">Turn a Rebrickable parts list into bricks you can 3D print.</p>

<p align="center">
  <a href="https://github.com/Shanedolin/BrickSlicer/releases">Download for Windows</a>
</p>

![A parts list opened in BrickSlicer](docs/screenshots/overview.png)

Open the CSV parts list of a set or your own build. BrickSlicer finds a 3D model for each piece, repairs it into a printable solid, sorts the pieces by color and lays them out on build plates. Each color becomes its own Bambu Studio project.

## Download

Get `BrickSlicer-0.1.0.exe` from [Releases](https://github.com/Shanedolin/BrickSlicer/releases) and run it. There's nothing to install.

- It takes 15 to 30 seconds to open, because it unpacks itself each time.
- It isn't code-signed, so Windows may warn you. Choose **More info**, then **Run anyway**.
- Build plates, filament matching and print times need [Bambu Studio](https://bambulab.com/en/download/studio). STL downloads work without it.

## How to use it

1. On [Rebrickable](https://rebrickable.com/), export a parts list as CSV.
2. Drop the file onto BrickSlicer.
3. Print the fit test: pairs of 2x2 bricks, from looser to tighter. Click the pair that holds but still comes apart.
4. Open a color in Bambu Studio and print it.

## Color trays

Each color sits next to its closest Bambu filament, with every piece and how many to print.

![Color trays](docs/screenshots/colors.png)

## Build plates

One color per plate, clear of the printer's cutter corner, with print times from Bambu Studio.

![Build plates](docs/screenshots/plates.png)

![One plate up close](docs/screenshots/plate-closeup.png)

## Printers

Projects are made for Bambu Lab printers with a 0.4 mm nozzle. Projects for the P1P, A1 mini and H2D have been checked by slicing them in Bambu Studio. For other printers, download the STL files.

## Status

This is an early version (0.1). The fit test is new and a full set hasn't been printed with it yet.

## Build from source

Needs Node 22.18 or newer. The first run downloads the Electron runtime, both LDraw libraries (about 210 MB) and Rebrickable's tables.

```powershell
npm install
npm run dev
```

| Command | What it does |
| --- | --- |
| `npm run dev` | Runs the app and reloads as code changes |
| `npm start` | Builds, then runs the built app |
| `npm run dist` | Makes the standalone Windows .exe in `dist/` |
| `npm test` | Unit tests |
| `npm run typecheck` | Type check |
| `npm run data -- --force` | Downloads the newest library and data (same as **Update library** in the app) |

## Credits

- Part models from the [LDraw](https://www.ldraw.org/) parts library, licensed [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). BrickSlicer rebuilds them into printable solids and resizes studs and tubes to fit.
- Part names, pictures and color data from [Rebrickable](https://rebrickable.com/downloads/).
- Printer presets and filament colors are read from your own Bambu Studio install.

BrickSlicer isn't affiliated with or endorsed by the LEGO Group, Bambu Lab, Rebrickable or LDraw.org. LEGO is a trademark of the LEGO Group.

## License

[MIT](LICENSE). The part library has its own license, listed under Credits.
