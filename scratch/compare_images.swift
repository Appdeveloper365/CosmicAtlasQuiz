// Compare two images at full resolution: mean absolute difference (0-255).
import CoreGraphics
import ImageIO
import Foundation

func load(_ path: String) -> CGImage {
    guard let src = CGImageSourceCreateWithURL(URL(fileURLWithPath: path) as CFURL, nil),
          let img = CGImageSourceCreateImageAtIndex(src, 0, nil) else {
        fatalError("cannot load \(path)")
    }
    return img
}

func pixels(_ img: CGImage) -> [UInt8] {
    let w = img.width, h = img.height
    var buf = [UInt8](repeating: 0, count: w * h * 4)
    let ctx = CGContext(data: &buf, width: w, height: h, bitsPerComponent: 8,
                        bytesPerRow: w * 4, space: CGColorSpace(name: CGColorSpace.sRGB)!,
                        bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue)!
    ctx.draw(img, in: CGRect(x: 0, y: 0, width: w, height: h))
    return buf
}

let a = load(CommandLine.arguments[1])
let b = load(CommandLine.arguments[2])
guard a.width == b.width, a.height == b.height else {
    print("size mismatch: \(a.width)x\(a.height) vs \(b.width)x\(b.height)")
    exit(1)
}
let pa = pixels(a), pb = pixels(b)
var sum = 0.0
var i = 0
while i < pa.count {
    sum += abs(Double(pa[i]) - Double(pb[i]))
    i += 4 // skip alpha
}
let mad = sum / (Double(pa.count / 4) * 3)
print(String(format: "MAD = %.2f (0 = identical, <3 ≈ same art with compression noise)", mad))