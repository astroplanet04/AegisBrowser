from PIL import Image,ImageDraw,ImageFont
import math
def mark(n):
    im=Image.new("RGBA",(512,512))
    d=ImageDraw.Draw(im)
    d.polygon([(256,18),(465,94),(440,305),(375,408),(256,494),(137,408),(72,305),(47,94)],"#53ead6")
    d.polygon([(256,18),(465,94),(440,305),(375,408),(256,494)],"#559eff")
    d.polygon([(256,98),(391,353),(314,353),(256,231),(197,353),(120,353)],"#0b162e")
    return im.resize((n,n),Image.Resampling.LANCZOS)
mark(256).save("installer/aegis.ico",sizes=[(i,i) for i in [16,24,32,48,64,128,256]])
for w,h,name in [(492,942,"panel"),(165,165,"badge")]:
    im=Image.new("RGB",(w,h),"#101828")
    d=ImageDraw.Draw(im)
    if w>200:
        for y in range(h):
            t=y/h
            d.line((0,y,w,y),fill=(10+int(9*t),21+int(32*t),43+int(64*t)))
        for i in range(52):
            d.line([(x,round(680+i*6+90*math.sin(x/135+i*.042))) for x in range(w)],fill=(45,110+i*2,220),width=2)
        d.text((246,395),"Aegis",font=ImageFont.truetype("C:/Windows/Fonts/segoeuib.ttf",78),anchor="mm",fill="white")
        d.text((246,474),"B R O W S E R",font=ImageFont.truetype("C:/Windows/Fonts/segoeui.ttf",31),anchor="mm",fill="#67ebdb")
        n,y=208,118
    else:n,y=135,15
    a=mark(n)
    im.paste(a,((w-n)//2,y),a)
    im.save("installer/"+name+".bmp")
