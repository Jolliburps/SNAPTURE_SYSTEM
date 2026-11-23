"""Local screening for a visible stain on light, plain paper close-ups."""
from PIL import ImageOps


def screen_paper(image):
    """Return a screening cue only. Color cannot identify a contaminant."""
    import cv2
    import numpy as np

    photo = ImageOps.exif_transpose(image).convert('RGB')
    if min(photo.size) < 160:
        return 'unclear'
    photo.thumbnail((640, 640))
    light, red, yellow = cv2.split(cv2.cvtColor(np.asarray(photo), cv2.COLOR_RGB2LAB))
    bright = light >= max(85, np.percentile(light, 70) * .72)
    count, regions, stats, _ = cv2.connectedComponentsWithStats(bright.astype('uint8'))
    if count < 2:
        return 'unclear'
    largest = 1 + stats[1:, cv2.CC_STAT_AREA].argmax()
    paper = regions == largest
    paper_area = int(paper.sum())
    if paper_area < .35 * paper.size:
        return 'unclear'
    # Fill holes made by printing and marks, then ignore the sheet boundary.
    kernel = cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (9, 9))
    mask = paper.astype('uint8')
    contours, _ = cv2.findContours(mask, cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_SIMPLE)
    cv2.drawContours(mask, contours, -1, 1, thickness=cv2.FILLED)
    interior = cv2.erode(mask, kernel).astype(bool)
    if interior.mean() < .30:
        return 'unclear'
    base_red = float(np.median(red[paper]))
    base_yellow = float(np.median(yellow[paper]))
    if max(abs(base_red - 128), abs(base_yellow - 128)) > 42:
        return 'unclear'
    red_delta = red.astype('float32') - base_red
    yellow_delta = yellow.astype('float32') - base_yellow
    chroma_change = np.hypot(red_delta, yellow_delta)
    if np.percentile(chroma_change[paper], 75) > 10:
        return 'unclear'
    colored_marks = interior & (chroma_change >= 11)
    marks = cv2.morphologyEx(colored_marks.astype('uint8'), cv2.MORPH_OPEN, np.ones((3, 3), 'uint8'))
    _, _, spots, _ = cv2.connectedComponentsWithStats(marks)
    for left, top, width, height, area in spots[1:]:
        if (max(12, int(paper_area * .00012)) <= area <= paper_area * .12
                and min(width, height) >= 3 and max(width, height) <= 5 * min(width, height)
                and np.median(yellow_delta[top:top + height, left:left + width]) >= 7):
            return 'visible_stain'
    if colored_marks[interior].mean() > .006:
        return 'unclear'
    return 'no_stain_seen'
