// Deterministic iOS icon: pad 1024x975 source to 1024x1024 by mirroring
// the top/bottom edge strips (seamless for space backgrounds).
// Preserves 100% of the original pixels. No alpha, no rounded corners.
import CoreGraphics
import ImageIO
import Foundation
import UniformTypeIdentifiers

let srcPath = "/Users/b/.gemini/antigravity/brain/479b33d0-dca2-4199-81f5-eb282cac665c/.user_uploaded/media_1797784030589_57e4e318.jpg"
let dstPath = "/Users/b/.gemini/antigravity/brain/479b33d0-dca2-4199-81f5-eb282cac665c/cosmic_atlas_id_icon_deterministic.jpg"

guard let src = CGImageSourceCreateWithURL(URL(fileURLWithPath: srcPath) as CFURL, nil),
      let img = CGImageSourceCreateImageAtIndex(src, 0, nil) else {
    fatalError("cannot read source image")
}
let w = img.width, h = img.height
guard w == 1024, h < 1024 else { fatalError("unexpected size \(w)x\(h)") }

let padTop = (1024 - h + 1) / 2      // 25
let padBottom = 1024 - h - padTop    // 24

let space = CGColorSpace(name: CGColorSpace.sRGB)!
let info = CGImageAlphaInfo.noneSkipLast.rawValue

func newContext(w: Int, h: Int) -> CGContext {
    let ctx = CGContext(data: nil, width: w, height: h, bitsPerComponent: 8,
                        bytesPerRow: 0, space: space, bitmapInfo: info)!
    ctx.interpolationQuality = .high
    return ctx
}

func flipV(_ image: CGImage) -> CGImage {
    let ctx = newContext(w: image.width, h: image.height)
    ctx.translateBy(x: 0, y: CGFloat(image.height))
    ctx.scaleBy(x: 1, y: -1)
    ctx.draw(image, in: CGRect(x: 0, y: 0, width: image.width, height: image.height))
    return ctx.makeImage()!
}

// Crop strips in image coordinates (origin top-left)
let topStrip = img.cropping(to: CGRect(x: 0, y: 0, width: w, height: padTop))!
let bottomStrip = img.cropping(to: CGRect(x: 0, y: h - padBottom, width: w, height: padBottom))!

let ctx = newContext(w: 1024, h: 1024)
// CG origin is bottom-left: bottom strip 0..padBottom, image padBottom..padBottom+h, top strip above
ctx.draw(flipV(bottomStrip), in: CGRect(x: 0, y: 0, width: w, height: padBottom))
ctx.draw(img, in: CGRect(x: 0, y: padBottom, width: w, height: h))
ctx.draw(flipV(topStrip), in: CGRect(x: 0, y: padBottom + h, width: w, height: padTop))

guard let out = ctx.makeImage() else { fatalError("compose failed") }
let dst = CGImageDestinationCreateWithURL(URL(fileURLWithPath: dstPath) as CFURL, UTType.jpeg.identifier as CFString, 1, nil)!
CGImageDestinationAddImage(dst, out, [kCGImageDestinationLossyCompressionQuality: 0.95] as CFDictionary)
guard CGImageDestinationFinalize(dst) else { fatalError("write failed") }
print("OK \(out.width)x\(out.height) -> \(dstPath)")