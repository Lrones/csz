# Checking CDXML and CDX in ChemDraw

Goal: find out whether CDXML and CDX files written by CSZ look right in ChemDraw, and whether ChemDraw files arrive
correctly in CSZ. It takes about 15 to 20 minutes. Please note your ChemDraw version.

## Files

Download them from this folder ([chemdraw-check/](chemdraw-check/)):

- `chemdraw-test.cdxml`: test drawing with 15 numbered objects
- `chemdraw-test-reference.png`: how that drawing looks in CSZ
- `chemdraw-test.cdx`: the same drawing as binary ChemDraw CDX (part D)
- `scheme-test.cdxml`, `scheme-test.cdx`: a complete reaction scheme (part C)

## Part A: CSZ → ChemDraw

Open `chemdraw-test.cdxml` in ChemDraw and put it next to `chemdraw-test-reference.png`. For each number note
**same**, **different (how?)** or **missing**. A screenshot of the ChemDraw window helps a lot.

| No. | What should be there | Look especially at |
|---|---|---|
| 1 | Arc arrow bulging **upwards**, head at the lower right | Does it bulge downwards? Then the sense of rotation is swapped |
| 2 | Equilibrium arrow (two half heads), "H₂O" above, "25 °C" below | Gap between the two lines; half heads top right / bottom left; do the texts move with the arrow? |
| 3 | Retrosynthetic arrow (double line, open head) | Hollow or filled? Line gap |
| 4 | Arrow with a cross in the middle ("reaction failed") | Is the cross there? |
| 5 | Arrow with a double stroke "//" | Is the double stroke there? |
| 6 | Dashed **red** arrow | Colour and dashes |
| 7 | Resonance arrow (heads at both ends) | – |
| 8 | Free S-curve with a head at the end | Same shape? |
| 9 | Chain with three double bonds: second line left, right, centred | Is the second line on the same side as in the reference? |
| 10 | Wedge, hashed wedge, wavy bond, bold bond | Wedge direction (narrow end at the middle C) |
| 11 | Electron arrows: black pair arrow from the O lone pair, blue fishhook | Curves with the right heads? |
| 12 | Yellow-filled six-membered ring, dashed blue frame with round corners, thick ellipse | Fill, corner radius, line width |
| 13 | Green N with OMe, CO₂Et and ¹³CH₃, in square brackets with "+" | Are OMe / CO₂Et **abbreviations** (double-click shows the structure)? Isotope 13 at the C? |
| 14 | Ferrocene (Fe with two Cp rings, η⁵) | Does ChemDraw see the multicentre bond? Formula C₁₀H₁₀Fe? |
| 15 | Text with *cis*/*trans* in italics, CH₂Cl₂ subscript, Δ | Italics, subscripts, special characters |

Also: the bold numbers 1–15 should appear as plain text. Run ChemDraw's Analysis or Check Structure on 9, 10, 13
and 14 and note any warnings.

## Part B: ChemDraw → CSZ

1. In ChemDraw, save `chemdraw-test.cdxml` under a new name (format CDXML) without changes.
2. Also save a typical drawing of your own (reaction scheme with conditions, wedges, a complex) as CDXML.
   Only use structures that are not confidential.
3. Open both files in CSZ with File → Open and compare them with ChemDraw. Note any differences.
4. Send both CDXML files along with your notes.

## Part C (optional)

Open `scheme-test.cdxml` in ChemDraw: are arrows, conditions and compound numbers in the same places as in CSZ?

## Part D: binary CDX

1. Open `chemdraw-test.cdx` in ChemDraw and compare it with `chemdraw-test-reference.png` as in part A. It should
   look the same as `chemdraw-test.cdxml`; note every difference between CDX and CDXML (especially no. 2 and 15:
   special characters ₂, °, Δ). Older ChemDraw versions without UTF-8 text may show them as "?".
2. Save a drawing of your own in ChemDraw as **CDX**, open it in CSZ and compare.

## Part E: groups and stacking order (beta 8)

1. In CSZ, draw a structure with a label under it and an arrow next to it, select all three and group them (Ctrl+G).
   Draw a filled rectangle over part of a structure and send it to the back (Page down with Shift), and put a text
   behind a coloured shape (to front / to back in the object menu).
2. Export as CDXML and as CDX and open both in ChemDraw. Does a click select the group as one object? Are the
   rectangle and the text in front of or behind the other objects as in CSZ?
3. In ChemDraw, group some objects and change their order (Object → Bring to Front / Send to Back), save as CDXML
   and CDX and open the files in CSZ. Are the group (Arrange lists it) and the order the same?

## Known not to transfer

CDXML has no equilibrium position (shifted half arrows), automatically shown lone pairs or highlights. Dotted lines
become dashed.
