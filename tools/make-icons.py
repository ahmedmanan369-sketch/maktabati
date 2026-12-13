from PIL import Image, ImageDraw

S = 4  # supersample
BASE = 512
TEAL_TOP = (74, 138, 122)
TEAL_BOT = (52, 106, 94)
WHITE = (255, 255, 255)
SHADE = (223, 240, 234)

def rounded(size, radius, top, bot):
    img = Image.new('RGBA', (size, size), (0, 0, 0, 0))
    grad = Image.new('RGBA', (size, size))
    d = ImageDraw.Draw(grad)
    for y in range(size):
        t = y / max(1, size - 1)
        c = tuple(int(top[i] + (bot[i] - top[i]) * t) for i in range(3)) + (255,)
        d.line([(0, y), (size, y)], fill=c)
    mask = Image.new('L', (size, size), 0)
    ImageDraw.Draw(mask).rounded_rectangle([0, 0, size - 1, size - 1], radius=radius, fill=255)
    img.paste(grad, (0, 0), mask)
    return img

def icon(size):
    n = size * S
    k = n / 512.0
    img = rounded(n, int(96 * k), TEAL_TOP, TEAL_BOT)
    d = ImageDraw.Draw(img)

    def p(x, y):
        return (x * k, y * k)

    # open book: two pages meeting at the spine
    left = [p(108, 196), p(250, 172), p(250, 352), p(108, 328)]
    right = [p(404, 196), p(262, 172), p(262, 352), p(404, 328)]
    d.polygon(left, fill=WHITE)
    d.polygon(right, fill=WHITE)
    # soft shading down the outer edges so the pages read as paper
    d.line([p(108, 196), p(108, 328)], fill=SHADE, width=int(7 * k))
    d.line([p(404, 196), p(404, 328)], fill=SHADE, width=int(7 * k))
    # spine
    d.line([p(256, 172), p(256, 352)], fill=(196, 224, 216), width=int(10 * k))

    # text lines on each page
    for i, y in enumerate((222, 258, 294)):
        w = 0.72 if i < 2 else 0.5
        d.line([p(132, y), p(132 + 96 * w, y - 3)], fill=(150, 190, 180), width=int(9 * k))
        d.line([p(380 - 96 * w, y - 3), p(380, y)], fill=(150, 190, 180), width=int(9 * k))

    # bookmark ribbon
    d.polygon([p(300, 160), p(336, 160), p(336, 236), p(318, 216), p(300, 236)], fill=(240, 197, 122))

    return img.resize((size, size), Image.LANCZOS)

for s in (192, 512):
    icon(s).save(f'icon-{s}.png')
    print('icon-%d.png' % s)
