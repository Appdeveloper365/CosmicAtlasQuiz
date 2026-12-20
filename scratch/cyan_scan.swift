// Scan a screenshot for cyan-ish pixels (reticle/beacon/ring/label accent #6ee7ff)
// and print a coarse ASCII map so structures can be identified by shape.
import CoreGraphics
import ImageIO
import Foundation

let path = CommandLine.arguments[1]
guard let src = CGImageSourceCreateWithURL(URL(fileURLWithPath: path) as CFURL, nil),
      let img = CGImageSourceCreateImageAtIndex(src, 0, nil) else { fatalError("load failed") }
let w = img.width, h = img.height
var buf = [UInt8](repeating: 0, count: w * h * 4)
let ctx = CGContext(data: &buf, width: w, height: h, bitsPerComponent: 8, bytesPerRow: w * 4,
                    space: CGColorSpace(name: CGColorSpace.sRGB)!,
                    bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue)!
ctx.draw(img, in: CGRect(x: 0, y: 0, width: w, height: h))
print("image \(w)x\(h)")

// Sample on a grid; mark cells with strong cyan content.
let cols = 100, rows = 100
let cw = w / cols, ch = h / rows
var grid = [[Character]](repeating: [Character](repeating: " ", count: cols), count: rows)
var cyanCount = 0
for gy in 0..<rows {
  for gx in 0..<cols {
    var hit = 0, tot = 0
    // sample a few pixels per cell
    for sy in stride(from: gy * ch, to: (gy + 1) * ch, by: max(1, ch / 3)) {
      for sx in stride(from: gx * cw, to: (gx + 1) * cw, by: max(1, cw / 3)) {
        let i = (sy * w + sx) * 4
        let r = Int(buf[i]), g = Int(buf[i + 1]), b = Int(buf[i + 2])
        tot += 1
        // cyan-ish: bright blue-green, clearly above red
        if b > 140 && g > 110 && g > r + 25 && b > r + 50 { hit += 1 }
      }
    }
    if hit > 0 {
      cyanCount += 1
      let frac = Double(hit) / Double(tot)
      grid[gy][gx] = frac > 0.6 ? "#" : (frac > 0.3 ? "+" : ".")
    }
  }
}
print("cyan-ish cells: \(cyanCount)/\(cols*rows)")
for row in grid { print(String(row)) }