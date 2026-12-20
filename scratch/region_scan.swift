// Focused scan: low-threshold cyan detection in a region, fine grid.
// Usage: swift region_scan.swift <png> <x0> <y0> <x1> <y1> [w] [h]
import CoreGraphics
import ImageIO
import Foundation

let path = CommandLine.arguments[1]
let x0 = Int(CommandLine.arguments[2])!, y0 = Int(CommandLine.arguments[3])!
let x1 = Int(CommandLine.arguments[4])!, y1 = Int(CommandLine.arguments[5])!
let cols = Int(CommandLine.arguments.count > 6 ? CommandLine.arguments[6] : "60")!
let rows = Int(CommandLine.arguments.count > 7 ? CommandLine.arguments[7] : "40")!

guard let src = CGImageSourceCreateWithURL(URL(fileURLWithPath: path) as CFURL, nil),
      let img = CGImageSourceCreateImageAtIndex(src, 0, nil) else { fatalError("load failed") }
let w = img.width, h = img.height
var buf = [UInt8](repeating: 0, count: w * h * 4)
let ctx = CGContext(data: &buf, width: w, height: h, bitsPerComponent: 8, bytesPerRow: w * 4,
                    space: CGColorSpace(name: CGColorSpace.sRGB)!,
                    bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue)!
ctx.draw(img, in: CGRect(x: 0, y: 0, width: w, height: h))
print("image \(w)x\(h), region (\(x0),\(y0))-(\(x1),\(y1))")

let cw = Double(x1 - x0) / Double(cols), chh = Double(y1 - y0) / Double(rows)
for gy in 0..<rows {
  var line = ""
  for gx in 0..<cols {
    var best = 0.0
    for sy in stride(from: Int(Double(y0) + Double(gy) * chh), to: Int(Double(y0) + Double(gy + 1) * chh), by: 2) {
      for sx in stride(from: Int(Double(x0) + Double(gx) * cw), to: Int(Double(x0) + Double(gx + 1) * cw), by: 2) {
        if sy < 0 || sx < 0 || sy >= h || sx >= w { continue }
        let i = (sy * w + sx) * 4
        let r = Int(buf[i]), g = Int(buf[i + 1]), b = Int(buf[i + 2])
        // low-threshold cyan: catches 40%-opacity #6ee7ff over dark bg (~44,92,102)
        let score = (b > 60 && g > 45 && g > r + 12 && b > r + 25) ? Double(b - r) / 255.0 : 0
        best = max(best, score)
      }
    }
    line += best > 0.55 ? "#" : (best > 0.35 ? "+" : (best > 0.15 ? "." : " "))
  }
  print(line)
}