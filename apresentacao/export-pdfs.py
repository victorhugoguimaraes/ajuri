"""Export the browser deck and the speaker script. Requires Chromium and ReportLab."""

import argparse
import os
import re
import subprocess
from pathlib import Path
from tempfile import TemporaryDirectory
from xml.sax.saxutils import escape

from reportlab.lib.colors import HexColor
from reportlab.lib.enums import TA_LEFT
from reportlab.lib.pagesizes import A4
from reportlab.lib.styles import ParagraphStyle
from reportlab.platypus import KeepTogether, PageBreak, Paragraph, SimpleDocTemplate


FOLDER = Path(__file__).resolve().parent
INK = HexColor('#182824')
MUTED = HexColor('#455750')
ORANGE = HexColor('#fa9819')
LINE = HexColor('#dce5e0')


def export_slides(chromium):
    file_url = (FOLDER / 'Ajuri.html').as_uri() + '?imprimir'
    with TemporaryDirectory(prefix='ajuri-pdf-') as folder:
        profile = Path(folder) / 'chromium'
        target = Path(folder) / 'Ajuri.pdf'
        subprocess.run([str(chromium), '--headless', '--disable-gpu', '--no-pdf-header-footer',
                        '--virtual-time-budget=5000', f'--user-data-dir={profile}',
                        f'--print-to-pdf={target}', file_url], check=True, timeout=35, capture_output=True)
        (FOLDER / target.name).write_bytes(target.read_bytes())


def make_style(name, **kwargs):
    return ParagraphStyle(name, alignment=TA_LEFT, textColor=INK, **kwargs)


def inline(text):
    return re.sub(r'\*\*(.+?)\*\*', r'<b>\1</b>', escape(text))


def script_chrome(canvas, doc):
    width, height = doc.pagesize
    canvas.setFillColor(ORANGE)
    canvas.rect(50, height - 35, 18, 3, fill=1, stroke=0)
    canvas.setFont('Helvetica-Bold', 9)
    canvas.setFillColor(INK)
    canvas.drawString(76, height - 37, 'AJURI')
    canvas.setStrokeColor(LINE)
    canvas.line(50, 45, width - 50, 45)
    canvas.setFont('Helvetica', 9)
    canvas.setFillColor(MUTED)
    canvas.drawString(50, 29, 'Roteiro de apresentação')
    canvas.drawRightString(width - 50, 29, str(doc.page))


def export_script():
    title = make_style('title', fontName='Helvetica-Bold', fontSize=24, leading=28, spaceAfter=15)
    slide_title = make_style('slide', fontName='Helvetica-Bold', fontSize=13, leading=16, spaceBefore=12, spaceAfter=7)
    body = make_style('body', fontName='Helvetica', fontSize=11, leading=15, spaceAfter=7)
    step = make_style('step', fontName='Helvetica', fontSize=11, leading=15, spaceAfter=7, leftIndent=17, firstLineIndent=-17)
    blocks = re.split(r'\r?\n---\r?\n', (FOLDER / 'Roteiro.md').read_text(encoding='utf-8'))
    story = []
    for index, block in enumerate(blocks):
        if index:
            story.append(PageBreak())
        group = []
        for line in block.splitlines():
            if line.startswith('# '):
                story.append(Paragraph(inline(line[2:]), title))
            elif line.startswith('## '):
                if group:
                    story.append(KeepTogether(group))
                group = [Paragraph(inline(line[3:].replace(' | ', '  ·  ')), slide_title)]
            elif line.strip():
                paragraph = Paragraph(inline(line), step if re.match(r'\d+\. ', line) else body)
                if group:
                    group.append(paragraph)
                else:
                    story.append(paragraph)
        if group:
            story.append(KeepTogether(group))

    document = SimpleDocTemplate(str(FOLDER / 'Roteiro-Ajuri.pdf'), pagesize=A4,
                                 leftMargin=50, rightMargin=50, topMargin=60, bottomMargin=60,
                                 title='Ajuri | Roteiro de apresentação', author='Ajuri')
    document.build(story, onFirstPage=script_chrome, onLaterPages=script_chrome)


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--chromium', type=Path, default=os.environ.get('CHROMIUM_PATH', 'chrome'))
    args = parser.parse_args()
    export_slides(args.chromium)
    export_script()
