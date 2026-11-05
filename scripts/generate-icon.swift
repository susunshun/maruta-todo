// Run: swift scripts/generate-icon.swift assets/maruta-icon.png
// Vector geometry matches assets/maruta-log.svg. No external image dependencies.
import AppKit
let size = 1024
let ctx = CGContext(data: nil, width: size, height: size, bitsPerComponent: 8, bytesPerRow: 0, space: CGColorSpaceCreateDeviceRGB(), bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue)!
ctx.translateBy(x: 0, y: 1024); ctx.scaleBy(x: 1, y: -1)
func color(_ hex: UInt32) -> CGColor { CGColor(red: CGFloat((hex >> 16) & 255)/255, green: CGFloat((hex >> 8) & 255)/255, blue: CGFloat(hex & 255)/255, alpha: 1) }
func fill(_ hex: UInt32) { ctx.setFillColor(color(hex)) }
func line(_ hex: UInt32, _ width: CGFloat) { ctx.setStrokeColor(color(hex)); ctx.setLineWidth(width); ctx.setLineCap(.round); ctx.setLineJoin(.round) }
fill(0x416E55); ctx.addPath(CGPath(roundedRect: CGRect(x:80,y:80,width:864,height:864), cornerWidth:192, cornerHeight:192, transform:nil)); ctx.fillPath()
ctx.translateBy(x:512,y:512);ctx.rotate(by: -.pi*28/180);ctx.translateBy(x:-512,y:-512)
let bark=CGMutablePath();bark.move(to:CGPoint(x:326,y:354));bark.addLine(to:CGPoint(x:690,y:354));bark.addCurve(to:CGPoint(x:815,y:512),control1:CGPoint(x:759,y:354),control2:CGPoint(x:815,y:425));bark.addCurve(to:CGPoint(x:690,y:670),control1:CGPoint(x:815,y:599),control2:CGPoint(x:759,y:670));bark.addLine(to:CGPoint(x:326,y:670));bark.closeSubpath();fill(0x8C4E2D);ctx.addPath(bark);ctx.fillPath()
let light=CGMutablePath();light.move(to:CGPoint(x:356,y:384));light.addLine(to:CGPoint(x:684,y:384));light.addCurve(to:CGPoint(x:767,y:437),control1:CGPoint(x:719,y:384),control2:CGPoint(x:748,y:405));light.addLine(to:CGPoint(x:356,y:437));light.closeSubpath();fill(0xB16E3D);ctx.addPath(light);ctx.fillPath()
func poly(_ points: [CGPoint], _ hex: UInt32, _ width: CGFloat) {line(hex,width);ctx.beginPath();ctx.move(to:points[0]);for point in points.dropFirst(){ctx.addLine(to:point)};ctx.strokePath()}
for (x,y,end) in [(425.0,463.0,771.0),(464,538,788),(412,611,736)] {poly([CGPoint(x:x,y:y),CGPoint(x:end,y:y)],0x623C29,18)}
poly([CGPoint(x:544,y:400),CGPoint(x:564,y:432),CGPoint(x:654,y:432)],0xD39253,12)
poly([CGPoint(x:591,y:580),CGPoint(x:611,y:552),CGPoint(x:689,y:552)],0xD39253,12)
let face=CGRect(x:200,y:354,width:252,height:316);fill(0xE9B971);ctx.fillEllipse(in:face);line(0x623C29,18);ctx.strokeEllipse(in:face)
line(0xC58947,12);ctx.strokeEllipse(in:CGRect(x:238,y:394,width:176,height:236));ctx.strokeEllipse(in:CGRect(x:275,y:436,width:102,height:152));fill(0xA76637);ctx.fillEllipse(in:CGRect(x:309,y:482,width:34,height:60))
poly([CGPoint(x:247,y:393),CGPoint(x:278,y:435)],0xA76637,12);poly([CGPoint(x:385,y:617),CGPoint(x:363,y:583)],0xA76637,12)
let bitmap=NSBitmapImageRep(cgImage:ctx.makeImage()!);try bitmap.representation(using:.png,properties:[:])!.write(to:URL(fileURLWithPath:CommandLine.arguments[1]))
