#!/usr/bin/env python3
"""Native local QR reader/writer adapter. Do not follow anything from a decoded symbol."""
import ctypes as C
from ctypes.util import find_library
import json
import sys
from pathlib import Path

from PIL import Image, ImageDraw, ImageFont


def library(name):
    p = find_library(name)
    if not p:
        raise RuntimeError("Missing local library: "+name)
    return C.CDLL(p)


class QRCode(C.Structure):
    _fields_ = [("version", C.c_int), ("width", C.c_int), ("data", C.POINTER(C.c_ubyte))]


def writer(rows, rail_width, height, output):
    qr = library("qrencode")
    qr.QRcode_encodeData.argtypes = [C.c_int, C.c_void_p, C.c_int, C.c_int]
    qr.QRcode_encodeData.restype = C.POINTER(QRCode)
    qr.QRcode_free.argtypes = [C.POINTER(QRCode)]
    qr.QRcode_free.restype = None
    font = ImageFont.load_default(size=14)
    with open(output, "xb") as out:
        for record in rows:
            text = record["token"].encode("ascii")
            buffer = C.create_string_buffer(text)
            code = qr.QRcode_encodeData(len(text), buffer, 7, 2)  # version 7 / Q
            if not code:
                raise RuntimeError("Could not encode the fixed local QR profile")
            try:
                n = code.contents.width
                if code.contents.version != 7 or n != 45:
                    raise RuntimeError("Unexpected QR version or module raster")
                native = bytes(0 if code.contents.data[i] & 1 else 255 for i in range(n*n))
            finally:
                qr.QRcode_free(code)
            raster = Image.frombytes("L", (n,n), native)
            raster = raster.resize((n*4,n*4), resample=Image.Resampling.NEAREST)
            rail = Image.new("L", (rail_width, height), 255)
            rail.paste(raster, ((rail_width-n*4)//2, 20))
            pen = ImageDraw.Draw(rail)
            labels = [record["reviewTag"], "TC "+record["timecode"], "FRAME "+str(record["frame"]).zfill(4)]
            for j,label in enumerate(labels):
                pen.text((rail_width//2, 222+j*17),label,fill=0,font=font,anchor="mt")
            out.write(rail.tobytes())


class Reader:
    def __init__(self):
        self.z=library("zbar")
        CPtr=C.c_void_p
        signatures={
            "zbar_image_scanner_create":(CPtr,[]),
            "zbar_image_scanner_destroy":(None,[CPtr]),
            "zbar_image_scanner_set_config":(C.c_int,[CPtr,C.c_int,C.c_int,C.c_int]),
            "zbar_image_scanner_enable_cache":(None,[CPtr,C.c_int]),
            "zbar_image_create":(CPtr,[]),
            "zbar_image_destroy":(None,[CPtr]),
            "zbar_image_set_format":(None,[CPtr,C.c_ulong]),
            "zbar_image_set_size":(None,[CPtr,C.c_uint,C.c_uint]),
            "zbar_image_set_data":(None,[CPtr,CPtr,C.c_ulong,CPtr]),
            "zbar_scan_image":(C.c_int,[CPtr,CPtr]),
            "zbar_image_first_symbol":(CPtr,[CPtr]),
            "zbar_symbol_next":(CPtr,[CPtr]),
            "zbar_symbol_get_type":(C.c_int,[CPtr]),
            "zbar_symbol_get_data":(CPtr,[CPtr]),
            "zbar_symbol_get_data_length":(C.c_uint,[CPtr]),
        }
        for name,(result,args) in signatures.items():
            f=getattr(self.z,name)
            f.restype=result
            f.argtypes=args
        self.s=self.z.zbar_image_scanner_create()
        if not self.s:
            raise RuntimeError("Cannot initialize the independent QR reader")
        # Enable only QR. Nothing decoded is interpreted as a file, command, credential or URL.
        if (self.z.zbar_image_scanner_set_config(self.s,0,0,0) != 0 or
                self.z.zbar_image_scanner_set_config(self.s,64,0,1) != 0):
            self.close()
            raise RuntimeError("Cannot restrict the reader to QR")
        self.z.zbar_image_scanner_enable_cache(self.s,0)

    def decode(self, raw, w, h):
        if len(raw) != w*h:
            raise RuntimeError("Invalid native QR luma buffer size")
        storage=C.create_string_buffer(raw,len(raw))
        z=self.z
        im=z.zbar_image_create()
        if not im:
            raise RuntimeError("Cannot allocate the independent QR reader image")
        try:
            z.zbar_image_set_format(im,int.from_bytes(b"Y800","little"))
            z.zbar_image_set_size(im,w,h)
            z.zbar_image_set_data(im,storage,len(raw),None)
            if z.zbar_scan_image(self.s,im)<0:
                raise RuntimeError("Independent QR scan failed")
            r=[]
            symbol=z.zbar_image_first_symbol(im)
            while symbol:
                n=z.zbar_symbol_get_data_length(symbol)
                if z.zbar_symbol_get_type(symbol)==64 and 0<n<=120:
                    q=C.string_at(z.zbar_symbol_get_data(symbol),n)
                    if q.startswith(b"AFT1|"):
                        try:
                            r.append(q.decode("ascii"))
                        except UnicodeDecodeError:
                            pass
                symbol=z.zbar_symbol_next(symbol)
            return r
        finally:
            z.zbar_image_destroy(im)

    def close(self):
        if self.s:
            self.z.zbar_image_scanner_destroy(self.s)
            self.s=None


def sequence(src, w, h, count):
    r=Reader()
    try:
        parts=[]
        with open(src,"rb") as f:
            for i in range(count):
                frame=f.read(w*h)
                if len(frame)!=w*h:
                    raise RuntimeError("Short rail witness at frame "+str(i))
                parts.append(r.decode(frame,w,h))
            if f.read(1):
                raise RuntimeError("Trailing rail witness pixels")
        print(json.dumps(parts,separators=(",",":")))
    finally:
        r.close()


def still(path):
    r=Reader()
    try:
        with Image.open(path) as a:
            if a.format not in ("PNG","JPEG") or getattr(a,"n_frames",1)!=1 or not (32<=a.width<=3072 and 32<=a.height<=2304):
                raise RuntimeError("Need one bounded JPEG/PNG review still")
            im=a.convert("L")
            print(json.dumps(r.decode(im.tobytes(),im.width,im.height),separators=(",",":")))
    finally:
        r.close()


if __name__=="__main__":
    mode=sys.argv[1]
    if mode=="write" and len(sys.argv)==6:
        rows=json.loads(Path(sys.argv[2]).read_text(encoding="utf-8"))
        writer(rows,int(sys.argv[3]),int(sys.argv[4]),sys.argv[5])
    elif mode=="read-sequence" and len(sys.argv)==6:
        sequence(sys.argv[2],int(sys.argv[3]),int(sys.argv[4]),int(sys.argv[5]))
    elif mode=="read-still" and len(sys.argv)==3:
        still(sys.argv[2])
    else:
        raise RuntimeError("Use scoped write/read-sequence/read-still")
