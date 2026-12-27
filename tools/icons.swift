// 아이콘 생성: swift tools/icons.swift
import AppKit

for size in [180, 192, 512] {
  let rep = NSBitmapImageRep(bitmapDataPlanes: nil, pixelsWide: size, pixelsHigh: size, bitsPerSample: 8,
    samplesPerPixel: 4, hasAlpha: true, isPlanar: false, colorSpaceName: .deviceRGB, bytesPerRow: 0, bitsPerPixel: 0)!
  NSGraphicsContext.current = NSGraphicsContext(bitmapImageRep: rep)
  NSColor(red: 124 / 255, green: 92 / 255, blue: 1, alpha: 1).setFill()
  NSRect(x: 0, y: 0, width: size, height: size).fill()
  let text = "노" as NSString
  let attrs: [NSAttributedString.Key: Any] = [
    .font: NSFont.systemFont(ofSize: CGFloat(size) * 0.62, weight: .heavy), .foregroundColor: NSColor.white,
  ]
  let box = text.size(withAttributes: attrs)
  text.draw(at: NSPoint(x: (CGFloat(size) - box.width) / 2, y: (CGFloat(size) - box.height) / 2), withAttributes: attrs)
  NSGraphicsContext.current?.flushGraphics()
  try! rep.representation(using: .png, properties: [:])!.write(to: URL(fileURLWithPath: "icons/icon-\(size).png"))
}
