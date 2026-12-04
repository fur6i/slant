# Slant

Slant is a local-first, open-source Windows app for handwritten notes, infinite whiteboards, and PDF annotation. A new library starts empty.

## Run on Windows

Build the app on Windows x64 with [Node.js](https://nodejs.org/) 22 or newer and [pnpm](https://pnpm.io/installation) 10 or newer. From this folder, run the following commands in PowerShell.

```powershell
pnpm install --frozen-lockfile
pnpm build:windows
```

Double-click **Start Slant.cmd** or open `dist/Slant-0.4.5/Slant.exe`. The build uses the Windows .NET Framework compiler and downloads a pinned WebView2 SDK from NuGet. Running Slant requires the [Microsoft Edge WebView2 Runtime](https://developer.microsoft.com/microsoft-edge/webview2/). Close any earlier version before launching the update. Keep the entire versioned folder together when copying the built app.

## Use Slant

- Open **Appearance** in the title toolbar to choose Light, Dark, or the Windows setting. Dark paper and whiteboards can be toggled separately. Imported PDFs and exported files retain their document colors.
- Open several documents and switch between them from the tab strip. Use the **Library** tab to find more documents or return to an open one. The second row of the editor toolbar holds settings for the selected tool.
- Choose **Freehand** or **Rectangle** in the lasso tool settings. Use **Color** above the selection to recolor ink, text, shapes, and sticky notes. Drag the lower-right handle, or use **Shrink selection** and **Enlarge selection**, to resize proportionally. Undo restores the previous size or colors.
- Use **Add custom color** (`+`) beside the default swatches to add a reusable slot. Open **Manage custom colors** (`…`) to edit or remove a slot. The selection color menu also shows saved swatches.
- Choose **Background** in the whiteboard toolbar to set the current board's pattern and color. Choose **Follow appearance** for automatic light and dark backgrounds. A manually chosen board background is also included in its exports.

- Create a notebook, whiteboard, or quick note from the workspace. Browse recent documents or switch the library between grid and list views. Use folders, favorites, and bookmarks to organize your work.
- A whiteboard can hold several infinite canvases. Choose a blank canvas, mind map, or task board. Add sticky notes, shapes, freehand ink, text, and images. Hold **Space** and drag to pan, use **Ctrl / Cmd** with the mouse wheel to zoom around the pointer, or navigate using the canvas map. On an infinite canvas, one finger pans and two fingers zoom.
- Open **Pen settings** from the pen button or the named profile in the toolbar. Choose fountain, ballpoint, brush, or pencil. Use a compatible stylus for pressure and tilt input. The preview shows the effect of the pressure, sharpness, and stabilization controls.
- Add blank, dotted, ruled, grid, or Cornell pages with your preferred size and orientation. Use the Pages panel to rename, reorder, or duplicate them.
- Import a PDF with **Import file** or drag it onto the app. Search notebook titles, page titles, typed text, and text extracted from PDFs.
- Export a document as PDF, a page or board as PNG, or an editable `.papertrail` backup. Whiteboard images include the area covered by their contents. PDF exports flatten page edits and preserve imported PDF content when possible. Editable backups include the original board coordinates, the pen strokes, and any imported PDF sources.

Slant uses the existing desktop library and preferences in `%LOCALAPPDATA%\Papertrail\Profile`. The app keeps the `.papertrail` and `.papertrail-library` formats so backups can move between versions.

### Transfer a library from the browser preview

If you created or changed documents in the browser preview, run `pnpm export:legacy` and open `http://127.0.0.1:4371` in the same browser profile. Choose **Export old library**, then use **Import file** in the desktop app to bring in the saved library backup. This adds those documents and folders to the desktop library. The transfer leaves the original library in the browser. Untouched samples from the old preview are filtered out.

## Design references

Slant uses an original interface and mark. The public Goodnotes guides informed the library and document workflows. PhotoCraft informed the compact tool grouping. [Goodnotes document interface](https://support.goodnotes.com/hc/en-us/articles/13682253498767-Improved-User-Interface) · [PhotoCraft](https://www.getartcraft.com/apps/photocraft)

The interface uses Source Sans 3, version 3.052, distributed under the SIL Open Font License. [Source Sans 3](https://github.com/adobe-fonts/source-sans/releases/tag/3.052R)

## License and privacy

Maintained by [fur6i](https://github.com/fur6i). Copyright © 2026 fur6i. Slant’s original code is available under the [MIT License](LICENSE). See [Legal and privacy](LEGAL.md) and [Third-party notices](THIRD_PARTY_NOTICES.md). In the app, open **Help → About Slant**.
