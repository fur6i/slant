# Third-party notices

The [MIT License](LICENSE) covers Margine’s original code and documentation. The components below retain their own licenses. Windows builds include the upstream license files in `licenses/`, plus the licenses accompanying PDF.js resources under `app/vendor/`.

| Component | License and provenance |
| --- | --- |
| Source Sans 3 3.052 | SIL Open Font License 1.1. The repository includes the unmodified upright variable WOFF2 from Adobe’s 3.052R release, with its Adobe copyright notice and license. [Release file](https://github.com/adobe-fonts/source-sans/blob/3.052R/WOFF2/VF/SourceSans3VF-Upright.ttf.woff2) · [License](assets/SourceSans3-OFL.md) |
| Inter and Caveat | SIL Open Font License 1.1. The Fontsource packages at 5.2.6 supply Inter 4.001 and Caveat 2.000. The release includes the package notices and the licenses from the Inter and Caveat projects. [Inter license](https://github.com/rsms/inter/blob/v4.1/LICENSE.txt) · [Caveat license](https://github.com/googlefonts/caveat/blob/main/OFL.txt) |
| PDF.js 5.4.149 | Apache License 2.0. Bundled CMaps, color profiles, standard fonts, and WebAssembly resources carry their own upstream notices where supplied. [PDF.js](https://github.com/mozilla/pdf.js) |
| pdf-lib 1.17.1 | MIT License. The bundle includes `@pdf-lib/standard-fonts`, the `afm` project, Adobe PDF Core 14 font metrics, `@pdf-lib/upng`, `pako`, and `tslib`. The release preserves the upstream notices, including the zlib notice and the Apache 2.0 terms cited in the bundled TypeScript helper code. [pdf-lib](https://github.com/Hopding/pdf-lib) |
| Microsoft Edge WebView2 SDK 1.0.3967.48 | Microsoft’s SDK license and third-party notice ship with the SDK libraries and loader. The desktop app uses the WebView2 Runtime installed on Windows. [WebView2 SDK on NuGet](https://www.nuget.org/packages/Microsoft.Web.WebView2/1.0.3967.48) |

## Adobe PDF Core 14 font metrics

The upstream `afm` project and `@pdf-lib/standard-fonts` converted the Adobe font metrics to JSON and compressed them. `pdf-lib` embeds the compressed data and its Adobe copyright notices. Margine’s build adds a notice to the bundle identifying that conversion and pointing to Adobe’s original redistribution terms, supplied as `Adobe-Core14-MustRead.html` in the release’s `licenses` directory. [Adobe notice in standard-fonts](https://github.com/Hopding/standard-fonts/blob/master/font_metrics/MustRead.html) · [Original afm project](https://github.com/chbrown/afm)
