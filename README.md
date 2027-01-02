<p align="center">
  <img src="build/icon.png" width="96" alt="">
</p>

<h1 align="center">BrickSlicer</h1>

<p align="center">Turn a Rebrickable parts list into bricks you can 3D print.</p>

<p align="center">
  <a href="https://github.com/Shanedolin/BrickSlicer/releases">Download for Windows</a>
</p>

![A parts list opened in BrickSlicer](docs/screenshots/overview.png)

Open the CSV parts list of a set or your own build. BrickSlicer finds a 3D model for each piece, repairs it into a printable solid, sorts the pieces by color, suggests a filament for each color and lays them out on build plates. Open the whole set as one Bambu Studio project, or one color at a time.

## Download

Get `BrickSlicer-0.3.0.exe` from [Releases](https://github.com/Shanedolin/BrickSlicer/releases) and run it. There's nothing to install.

- It takes 15 to 30 seconds to open, because it unpacks itself each time.
- It isn't code-signed, so Windows may warn you. Choose **More info**, then **Run anyway**.
- Bambu projects, print times and Bambu's filament colors need [Bambu Studio](https://bambulab.com/en/download/studio). STL downloads work without it.

## How to use it

1. On [Rebrickable](https://rebrickable.com/), export a parts list as CSV.
2. Drop the file onto BrickSlicer.
3. Print the fit test: pairs of 2x2 bricks, from looser to tighter. Click the pair that holds but still comes apart.
4. Pick a filament for each color.
5. Open everything in one project, or one color, in Bambu Studio and print it.

## Filament colors

Each brick color is shown beside its closest filament, so you can judge the match by eye.

- Tap **Bambu**, **Overture**, **SUNLU** or **eSUN** to see that brand's closest color, or choose another from the list.
- **Confirm** the one you want to print with. It's remembered for every set, and so is your pick from each brand.
- Tick your spools under **My filaments** to have suggestions come from those.
- Only PLA, PLA+ and matte are listed, plus Bambu's translucent PLA for clear parts.
- Projects use Bambu Studio's preset for the brand where it has one, and Generic PLA otherwise.

![Filament colors](docs/screenshots/colors.png)

## Build plates

One color per plate, clear of the printer's cutter corner, with print times from Bambu Studio.

**Open in One Project** puts every plate in one Bambu Studio project, each set to its color's filament. Colors that use the same spool share a filament slot. You can also open one color at a time, or download a project for each.

![Build plates](docs/screenshots/plates.png)

![One plate up close](docs/screenshots/plate-closeup.png)

## Export for iDither

Open a parts list, choose **Export for iDither**, select a Snapmaker U1 or Bambu P3C bed and click **Save 3MF**. Drag the saved file into [Bricks](https://idither.com/bricks) to match the colors to your filaments using Dual Wall Dithering. BrickSlicer saves the file locally. You can use this export without Bambu Studio.

The 3MF keeps every selected printable piece on one plate with a separate unmixed slot for each original brick color. If the pieces do not fit, select fewer pieces or adjust the spacing. Check prime tower and brim clearance in your slicer.

**Include printed designs** adds supported flat, opaque LDraw artwork as face paint. Decorated molds stay upright unless you choose a rotation. Missing designs are flagged. For unsupported prints such as image textures or curved artwork, clear the checkbox to export the base colors alone.

Try [one arrow brick](examples/Arrow%20brick.csv), [seven pieces in six colors](examples/Six%20colors.csv) or [four printed bricks](examples/Printed%20bricks.csv).

![Export for iDither with four printed bricks](docs/screenshots/idither.png)

## Printers

Bambu Studio projects are made for Bambu Lab printers with a 0.4 mm nozzle. Projects for the P1P, A1 mini and H2D have been checked by slicing them in Bambu Studio. For other printers, download the STL files.

## Status

This is an early version (0.3). The fit test is new and a full set hasn't been printed with it yet.

## Build from source

Needs Node 22.18 or newer. The first run downloads the Electron runtime, both LDraw libraries (about 210 MB), Rebrickable's tables and SpoolmanDB's filament colors.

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

### Build on an Apple Silicon Mac

Run `npm ci` and `npm run dist:mac` from the project folder. Open `dist/mac-arm64/BrickSlicer.app`. The build uses the Mac's `codesign` tool to sign the app locally. Public distribution requires separate signing and notarization.

For Bambu projects and print estimates, install Bambu Studio in `/Applications` or `~/Applications`. BrickSlicer reads the printer profiles from the app bundle and the selected printer and plate from your Bambu Studio preferences. STL export works without Bambu Studio.

## Credits

- Part models from the [LDraw](https://www.ldraw.org/) parts library, licensed [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). BrickSlicer rebuilds them into printable solids and resizes studs and tubes to fit.
- Part names, pictures and color data from [Rebrickable](https://rebrickable.com/downloads/).
- Printer presets and Bambu filament colors are read from your own Bambu Studio install.
- Overture, SUNLU and eSUN colors from [SpoolmanDB](https://github.com/Donkie/SpoolmanDB) (MIT). They're community values, so check a color by eye before a big print.

BrickSlicer isn't affiliated with or endorsed by the LEGO Group, Bambu Lab, Rebrickable or LDraw.org. LEGO is a trademark of the LEGO Group.

## License

[MIT](LICENSE). The part library has its own license, listed under Credits.
