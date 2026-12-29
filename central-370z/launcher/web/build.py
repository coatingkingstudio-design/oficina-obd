#!/usr/bin/env python3
"""Puts the car photos into the home screen page and writes it to the app assets.

usage: build.py PHOTO_DIR [EXTRA_COPY]
PHOTO_DIR holds s0.webp, s1.webp, s3.webp, s4.webp and s6.webp (car on a transparent background).
The photos and the generated page stay out of git: this repository is public.
"""
import base64
import json
import os
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
ANGLES = [('s0', 'Frente'), ('s1', 'Dianteira ¾'), ('s3', 'Traseira ¾'), ('s4', 'Traseira'), ('s6', 'Lateral')]


def main():
    photo_dir = sys.argv[1]
    photos = []
    for name, label in ANGLES:
        with open(os.path.join(photo_dir, name + '.webp'), 'rb') as f:
            photos.append({'name': label, 'src': 'data:image/webp;base64,' + base64.b64encode(f.read()).decode()})
    with open(os.path.join(HERE, 'garage.html'), encoding='utf-8') as f:
        html = f.read()
    assert '/*PHOTOS*/[]' in html
    html = html.replace('/*PHOTOS*/[]', json.dumps(photos, ensure_ascii=False))
    targets = [os.path.join(HERE, '..', 'app', 'src', 'main', 'assets', 'garage.html')] + sys.argv[2:]
    for target in targets:
        os.makedirs(os.path.dirname(os.path.abspath(target)), exist_ok=True)
        with open(target, 'w', encoding='utf-8') as f:
            f.write(html)


if __name__ == '__main__':
    main()
