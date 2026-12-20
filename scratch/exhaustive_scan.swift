// Exhaustive per-pixel cyan scan of a region at fine resolution.
// Permissive threshold catches even faint/pulsing cyan. Marks any pixel
// where blue-green clearly dominates red.
import CoreGraphics
import ImageIO
import Foundation

let path = CommandLine.arguments[1]
let x0 = Int(CommandLine.arguments[2])!, y0 = Int(CommandLine.arguments[3])!
let x1 = Int(CommandLine.arguments[4])!, y1 = Int(CommandLine.arguments[5])!
let cell = Int(CommandLine.arguments.count > 6 ? CommandLine.arguments[6] : "3")!

guard let src = CGImageSourceCreateWithURL(URL(fileURLWithPath: path) as CFURL, nil),
      let img = CGImageSourceCreateImageAtIndex(src, 0, nil) else { fatalError("load failed") }
let w = img.width, h = img.height
var buf = [UInt8](repeating: 0, count: w * h * 4)
let ctx = CGContext(data: &buf, width: w, height: h, bitsPerComponent: 8, bytesPerRow: w * 4,
                    space: CGColorSpace(name: CGColorSpace.sRGB)!,
                    bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue)!
ctx.draw(img, in: CGRect(x: 0, y: 0, width: w, height: h))

let cols = (x1 - x0) / cell, rows = (y1 - y0) / cell
var out = ""
var total = 0
for gy in 0..<rows {
  var line = ""
  var rowHits = 0
  for gx in 0..<cols {
    var best = 0.0
    for sy in y0 + gy * cell ..< min(y0 + (gy + 1) * cell, h) {
      for sx in x0 + gx * cell ..< min(x0 + (gx + 1) * cell, w) {
        let i = (sy * w + sx) * 4
        let r = Int(buf[i]), g = Int(buf[i + 1]), b = Int(buf[i + 2])
        if b > 50 && g > r + 10 && b > r + 20 {
          best = max(best, Double(b - r) / 255.0)
        }
      }
    }
    if best > 0 { rowHits += 1 }
    line += best > 0.45 ? "#" : (best > 0.25 ? "+" : (best > 0.08 ? "." : " "))
  }
  total += rowHits
  if rowHits > 0 { out += String(format: "y%4d |%@|\n", y0 + gy * cell, line) }
}
print("cyan cells total: \(total)  (region x\(x0)-\(x1) y\(y0)-\(y1), cell \(cell)px)")
print(out)