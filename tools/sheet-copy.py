# Dumps the approved-copy tab of SA_Digital_Audit_Questions as JSON on stdout.
#
# Split out from the .js for the same reason as copy-inventory: openpyxl reads
# xlsx properly and node does not, and keeping the extraction in one place means
# the generator and the Supabase loader cannot disagree about what a column is.
#
#   python3 tools/sheet-copy.py reference/SA_Digital_Audit_Questions_6-24-26.xlsx "Last UpdatedApproved 62426"
import sys, json, openpyxl

# Column positions, 0-based, as the sheet has them. Named rather than inlined
# because H-K were added after the first seven and the next addition should not
# silently shift what "the body" means.
CAT, SEC, AEO, Q, WEIGHT, TITLE, BODY, LENGTH, DIFF, CLIMIT, POINTS = range(11)

def main(path, tab):
    ws = openpyxl.load_workbook(path, data_only=True)[tab]
    out = []
    for i, r in enumerate(ws.iter_rows(min_row=2, values_only=True), start=2):
        if len(r) <= Q or r[Q] in (None, ''):
            continue
        g = lambda n: r[n] if len(r) > n else None
        s = lambda n: ('' if g(n) in (None, '') else str(g(n)))
        out.append({
            'row': i,
            'category': s(CAT) or None,
            'section': s(SEC) or None,
            'aeo_relevant': s(AEO) or None,
            'question': s(Q).strip(),
            'weight': s(WEIGHT) or None,
            # Leading and trailing whitespace is stripped; whitespace INSIDE is
            # not. The difference matters. A trailing space is an artifact of
            # typing in a cell -- leaving it in made five entries show up as
            # changed copy when only their invisible tail had moved, which is
            # exactly the noise that hides a real edit. The hard line breaks
            # mid-sentence are part of the transcription and a test checks they
            # survive here; gtextFor squashes them on the way to a report.
            'action_title': s(TITLE).strip(),
            'action_items': s(BODY).strip(),
            'body_length': g(LENGTH),
            'differential': g(DIFF),
            'character_limit': g(CLIMIT),
            'allocated_points': g(POINTS),
        })
    json.dump(out, sys.stdout, ensure_ascii=False)

if __name__ == '__main__':
    main(sys.argv[1], sys.argv[2])
