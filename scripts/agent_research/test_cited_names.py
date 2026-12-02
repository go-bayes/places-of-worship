"""Internal cited-name admission and first-pass boundary."""
import json
import unittest
from pathlib import Path

import first_pass
import intake
import lib

HERE = Path(__file__).resolve().parent
NAME = "Rev'd Pat Example"


def fixture(name):
    return json.loads((HERE / 'fixtures' / name).read_text())


class CitedNameTests(unittest.TestCase):
    def dossier(self, quote=None, value=None, locator=None):
        dossier = fixture('internal-review-bundle.json')['dossier']
        claim = dossier['claims'][0]
        claim['value'] = value if value is not None else f'opened 1891 under {NAME}'
        claim['quoted_support'] = quote if quote is not None else f'built in 1891 under {NAME}'
        if locator:
            claim['source']['locator'] = locator
        dossier['personal_details_quarantine']['items'] = []
        dossier['personal_details_quarantine']['item_count'] = 0
        dossier['personal_details_quarantine']['redacted'] = False
        return dossier

    def test_capture_and_bundle_keep_qualified_name(self):
        dossier = self.dossier()
        dossier['place']['name'] = f'{NAME} / Pat Example'
        dossier['status_assessment']['basis'] = f'{NAME} signed the notice.'
        lib.quarantine_dossier(dossier, admit_cited_names=True)
        self.assertIn(NAME, dossier['claims'][0]['value'])
        self.assertNotIn('Pat Example', dossier['place']['name'])
        self.assertNotIn('Pat Example', dossier['status_assessment']['basis'])
        items = dossier['personal_details_quarantine']['items']
        self.assertTrue(any(item.get('admitted_by_rule') == lib.CITED_NAME_RULE and item['field'] == 'value'
                            and (item['start'], item['end']) == (18, 35) for item in items))
        lib.redact_quarantine(dossier)
        self.assertEqual(dossier['personal_details_quarantine']['items'][0]['admitted_by_rule'], lib.CITED_NAME_RULE)
        lib.bundle_quarantine(dossier)
        self.assertEqual(dossier['personal_details_quarantine']['items'][0]['admitted_by_rule'], lib.CITED_NAME_RULE)
        bundle = fixture('internal-review-bundle.json')
        bundle['dossier'] = dossier
        self.assertEqual(intake.validate_bundle(bundle), [])

    def test_nonqualifying_names_are_withheld(self):
        cases = [
            self.dossier(value='opened under Dr Pat Example', quote='built under Dr Pat Example'),
            self.dossier(quote='built in 1891'),
            self.dossier(quote="built in 1891 under Pat Examples"),
            self.dossier(locator='https://www.example-parish.nz/history'),
        ]
        for dossier in cases:
            with self.subTest(dossier['claims'][0]):
                lib.quarantine_dossier(dossier, admit_cited_names=True)
                self.assertNotIn('Pat Example', json.dumps({k: v for k, v in dossier.items() if k != 'personal_details_quarantine'}))
                self.assertFalse(any('admitted_by_rule' in item for item in dossier['personal_details_quarantine']['items']))

    def test_extra_name_demotes_cover(self):
        dossier = self.dossier()
        lib.quarantine_dossier(dossier, extra_names=['pat example'], admit_cited_names=True)
        self.assertNotIn('Pat Example', json.dumps({k: v for k, v in dossier.items() if k != 'personal_details_quarantine'}))
        self.assertFalse(any('admitted_by_rule' in item for item in dossier['personal_details_quarantine']['items']))

    def test_first_pass_still_refuses_name(self):
        record = fixture('first-pass-researched.json')
        claim = record['dossier']['claims'][0]
        claim['value'] += f' under {NAME}'
        claim['quoted_support'] += f' under {NAME}'
        record['dossier']['personal_details_quarantine']['items'] = [
            {'kind': 'person_name', 'context_claim_id': claim['claim_id'], 'admitted_by_rule': lib.CITED_NAME_RULE,
             'field': 'value', 'start': claim['value'].index(NAME), 'end': claim['value'].index(NAME) + len(NAME)}]
        record['dossier']['personal_details_quarantine']['item_count'] = 1
        self.assertTrue(any('personal details' in error for error in first_pass.submission_errors(record)))
        self.assertIn('a first-pass record cannot carry cited-name rule items', first_pass.submission_errors(record))

    def test_first_pass_refuses_rule_items_the_legacy_screen_misses(self):
        # "Pastor." with a full stop escapes the legacy honorific expression; the explicit refusal
        # of rule items keeps such a record out of the first pass whatever the deployment flag says
        name = 'Pastor. Pat Example'
        record = fixture('first-pass-researched.json')
        claim = record['dossier']['claims'][0]
        claim['value'] += f' under {name}'
        claim['quoted_support'] += f' under {name}'
        record['dossier']['personal_details_quarantine']['items'] = [
            {'kind': 'person_name', 'context_claim_id': claim['claim_id'], 'admitted_by_rule': lib.CITED_NAME_RULE,
             'field': field, 'start': claim[field].index(name), 'end': claim[field].index(name) + len(name)}
            for field in ('value', 'quoted_support')]
        record['dossier']['personal_details_quarantine']['item_count'] = 2
        self.assertIn('a first-pass record cannot carry cited-name rule items', first_pass.submission_errors(record))

    def test_normal_form(self):
        self.assertEqual(lib.rule_normal_form(" REV’D\u00a0PAT\t EXAMPLE "), "rev'd pat example")
        self.assertEqual(lib.rule_normal_form('ÄABC'), 'Äabc')
        for honorific, expected in [('Rev.', False), ('Fr.', True), ('Dr', False)]:
            self.assertEqual(lib.honorific_name_matches(f'{honorific} Pat Example')[0][3], expected)
        for text in ("Rev'd Pat Example.", "(Rev'd Pat Example)"):
            self.assertTrue(lib.honorific_name_matches(text)[0][3])
        for text in ("Rev'd\u0085Pat Example", "Rev'd\ufeffPat Example", "Rev'd  Pat Example", "Rev'd Pat Example\u0085", "Rev'd Pat Example/"):
            matches = lib.honorific_name_matches(text)
            self.assertFalse(any(match[3] for match in matches))
        self.assertFalse(lib.quote_contains_name("Rev'd Pat Examples", "rev'd pat example"))
        self.assertFalse(lib.quote_contains_name("Rev'd Pat Example-Smith", "rev'd pat example"))

    def test_known_admitted_forms_are_allowed_only_in_claim_fields(self):
        dossier = self.dossier()
        lib.quarantine_dossier(dossier, admit_cited_names=True)
        items = dossier['personal_details_quarantine']['items']
        known = lib.known_values(items, include_admitted=True)
        admitted_names, errors = intake.cited_name_coverage(dossier)
        self.assertEqual(errors, [])
        lib.redact_quarantine(dossier)
        lib.bundle_quarantine(dossier)
        schema, root = lib.dossier_screen_schema()
        self.assertEqual(lib.known_value_findings(dossier, known, schema, root, 'dossier', admitted_names), [])
        dossier['place']['name'] = 'Pat Example chapel'
        dossier['status_assessment']['basis'] = NAME
        self.assertEqual(set(lib.known_value_findings(dossier, known, schema, root, 'dossier', admitted_names)),
                         {'dossier.place.name', 'dossier.status_assessment.basis'})
        findings = lib.screen_spans(dossier, schema, root, frozenset(), known, 'dossier', admitted_names)
        self.assertTrue(any(f['path'] == 'dossier.place.name' and f['detector'] == 'known_value' for f in findings))
        self.assertTrue(any(f['path'] == 'dossier.status_assessment.basis' for f in findings))

    def test_parser_detector_mask_and_quote(self):
        rule = lib.cited_name_rule()
        self.assertIn('Dr', rule['stop_titles'])
        self.assertEqual([(n['start'], n['end']) for n in lib.parsed_names("Rev'd Pat Example Dr Jo Sample")], [])
        self.assertEqual([(n['start'], n['end']) for n in lib.parsed_names("Rev'd Pat Example Bishop Jo Sample")], [(18, 34)])
        self.assertEqual([(n['start'], n['end']) for n in lib.parsed_names("Rev'd Pat Example, Bishop Jo Sample")], [(0, 17), (19, 35)])
        self.assertEqual(lib.parsed_names("éRev'd Pat Example"), [])
        self.assertEqual(lib.parsed_names("Rev'd\u0085Pat Example"), [])
        self.assertEqual(lib.parsed_names("Rev'd Pat Jo Lee Example"), [])
        self.assertEqual([x[2] for x in lib.explicit_title_hits("éRev'd Pat Example")], ["Rev'd Pat"])
        self.assertEqual([x[2] for x in lib.explicit_title_hits("Rev'd\u0085Pat Example")], ["Rev'd\u0085Pat"])
        self.assertEqual(lib.explicit_title_hits("xRev'd Pat"), [])
        admission = lib.Admission(frozenset({"rev'd pat example"}), {'claims[0].value': ((0, 17),)})
        self.assertEqual(lib.mask_spans("Rev'd Pat Example Dr Jo Sample", 'dossier.claims[0].value', admission),
                         ' ' * 17 + ' Dr Jo Sample')
        self.assertEqual(lib.mask_spans("Rev'd Pat Example", 'dossier.claims[1].value', admission), "Rev'd Pat Example")
        self.assertTrue(lib.quote_contains_name("(Rev'd Pat Example)", "rev'd pat example"))
        self.assertFalse(lib.quote_contains_name("Rev'd Pat Examples", "rev'd pat example"))
        self.assertFalse(lib.quote_contains_name("Pastor Pat Example", "pastor pat"))
        self.assertFalse(lib.quote_contains_name("REV'D PAT EXAMPLE", "rev'd pat example"))

    def test_producer_withholds_embedded_and_nonclaim_recurrences(self):
        dossier = self.dossier()
        dossier['claims'][1]['note'] = 'Pat Examples wrote the history.'
        dossier['place']['name'] = 'Pat Example chapel'
        dossier['status_assessment']['basis'] = "REV'D PAT EXAMPLE signed."
        lib.quarantine_dossier(dossier, admit_cited_names=True)
        self.assertIn(NAME, dossier['claims'][0]['value'])
        self.assertNotIn('Pat Example', dossier['claims'][1]['note'])
        self.assertNotIn('Pat Example', dossier['place']['name'])
        self.assertNotIn("REV'D PAT EXAMPLE", dossier['status_assessment']['basis'])

    def test_float_written_span_is_invalid(self):
        bundle = fixture('internal-review-bundle.json')
        dossier = self.dossier()
        lib.quarantine_dossier(dossier, admit_cited_names=True)
        lib.redact_quarantine(dossier)
        lib.bundle_quarantine(dossier)
        bundle['dossier'] = dossier
        raw = json.dumps(bundle).replace('"start": 18,', '"start": 18.0,', 1)
        self.assertNotEqual(raw, json.dumps(bundle))
        self.assertEqual(intake.validate_bundle(intake.parse_json(json.dumps(bundle))), [])
        self.assertTrue(intake.validate_bundle(intake.parse_json(raw)))


    def test_recurrence_form_and_short_name(self):
        self.assertEqual(lib.recurrence_skeleton('Ｐａｔ\u3000Ｅｘａｍｐｌｅ'), 'patexample')
        self.assertEqual(lib.recurrence_skeleton('ＲＥＶ’Ｄ\tＰＡＴ'), 'revdpat')
        self.assertEqual(lib.recurrence_skeleton('Pat Smith' + chr(0x2011) + 'Jones'), 'patsmithjones')
        self.assertEqual(lib.recurrence_skeleton('P' + chr(0xE1) + 't ' + chr(0xC9) + 'xample'), 'patexample')
        self.assertEqual(lib.parsed_names("Rev'd Jo"), [])
        self.assertTrue(lib.find_personal_details("Rev'd Jo"))

    def test_admission_is_opt_in_so_pilot_copies_carry_no_name(self):
        # the pilot and other producers call quarantine_dossier without admit_cited_names; their
        # redacted copies go to the public repository, so every name is withheld (ruling of 2026-12-02)
        dossier = self.dossier()
        lib.quarantine_dossier(dossier)
        self.assertFalse(any('admitted_by_rule' in item for item in dossier['personal_details_quarantine']['items']))
        lib.redact_quarantine(dossier)
        self.assertNotIn('Pat Example', json.dumps(dossier, ensure_ascii=False))

    def test_variant_recurrence_demotes_the_admission(self):
        dossier = self.dossier()
        dossier['place']['name'] = 'Pat-Example chapel'
        lib.quarantine_dossier(dossier, admit_cited_names=True)
        self.assertFalse(any('admitted_by_rule' in item for item in dossier['personal_details_quarantine']['items']))
        self.assertNotIn("Rev'd Pat Example", json.dumps(dossier['claims'], ensure_ascii=False))
        self.assertNotIn('Pat-Example', dossier['place']['name'])
        lib.redact_quarantine(dossier)
        lib.bundle_quarantine(dossier)
        bundle = fixture('internal-review-bundle.json')
        bundle['dossier'] = dossier
        self.assertEqual(intake.validate_bundle(bundle), [])

    def test_variant_of_a_withheld_name_demotes_the_admission(self):
        dossier = self.dossier()
        dossier['claims'][1]['note'] = 'Dr Pat-Example wrote the history.'
        lib.quarantine_dossier(dossier, admit_cited_names=True)
        self.assertFalse(any('admitted_by_rule' in item for item in dossier['personal_details_quarantine']['items']))
        self.assertNotIn('Pat Example', json.dumps(dossier['claims'], ensure_ascii=False))
        self.assertNotIn('Pat-Example', json.dumps(dossier['claims'], ensure_ascii=False))

    def test_pilot_withholds_a_dotted_title(self):
        # the legacy expression misses "Pastor." with a full stop; the producer's explicit title
        # search withholds it from the pilot's copies
        name = 'Pastor. Pat Example'
        dossier = self.dossier(value=f'opened 1891 under {name}', quote=f'built in 1891 under {name}')
        lib.quarantine_dossier(dossier)
        lib.redact_quarantine(dossier)
        self.assertNotIn('Pat Example', json.dumps(dossier, ensure_ascii=False))

    def test_clipped_quotation_never_ends_in_a_whole_name(self):
        import research_place
        quote = 'x' * 589 + ' Pastor Pat Bishop'
        clipped = research_place._clip(quote, 600)
        self.assertEqual(len(clipped), 600)
        self.assertEqual(lib.parsed_names(clipped), [])

    def test_case_fold_table_is_unicode_full_folding_to_ascii(self):
        # the policy's table holds exactly the full case foldings that differ from lower case
        # and contain an ascii character; typescript and rust read the same table
        expected = {chr(n): chr(n).casefold() for n in range(0x110000)
                    if not 0xD800 <= n <= 0xDFFF and chr(n).casefold() != chr(n).lower()
                    and any(ord(x) < 128 for x in chr(n).casefold())}
        self.assertEqual(lib.cited_name_rule()['recurrence_case_fold'], expected)
        self.assertEqual(lib.recurrence_skeleton('PASTOR GRO' + chr(0x1E9E)), 'pastorgross')
        self.assertEqual(lib.recurrence_skeleton('Gro' + chr(0xDF)), 'gross')
        self.assertEqual(lib.recurrence_skeleton('AL' + chr(0x130)), 'ali')
        self.assertEqual(lib.recurrence_skeleton(chr(0xFB01)), 'fi')

    def test_whole_name_or_nothing_at_the_right_boundary(self):
        for text in ['Pastor Pat Example\tSmith', 'Pastor Pat Example\nSmith', 'Pastor Pat Example  Smith',
                     'Pastor Pat Example J. Smith', 'Pastor Pat Example.Smith', 'Pastor Pat Example' + chr(0x85) + 'Smith',
                     'Pastor Pat Example\t', 'Pastor Pat Example is here', 'Pastor Pat Example Dr Jo',
                     'Pastor Pat Example ', 'Pastor Pat Bishop', 'Pastor Pat de Silva', 'Pastor Pat van Dijk',
                     'Pastor Pat ' + chr(0xC9) + 'vrard', 'Pastor Pat ' + chr(0x100) + 'poro',
                     'Pastor Pat Smith' + chr(0x2011) + 'Jones', 'Pastor Pat Example,Smith', 'Pastor Pat Example. Then',
                     'Pastor Pat Jones, Jr.', 'Pastor Pat St. Example', 'Pastor Pat Example, ' + chr(0xC9) + 'vrard']:
            self.assertIsNone(lib.parse_name(text, 0), repr(text))
        for text in ['Pastor Pat Example', 'Pastor Pat Example, the vicar', 'Pastor Pat Example, 1891',
                     'Pastor Pat Example).', 'Pastor Pat Example;\nnext', 'Pastor Pat Example, Bishop Jo Sample']:
            self.assertEqual(lib.parse_name(text, 0)['end'], 18, repr(text))

    def test_declared_spans_only(self):
        admission = lib.Admission(frozenset({lib.name_key(NAME)}), {'claims[0].value': ((0, 17),)})
        self.assertEqual(lib.mask_spans(NAME + ' ' + NAME, 'dossier.claims[0].value', admission), ' ' * 17 + ' ' + NAME)
        self.assertEqual(lib.mask_spans(NAME, 'dossier.claims[0].quoted_support', admission), NAME)

    def test_independently_withheld_civil_name_demotes_cover(self):
        dossier = self.dossier()
        dossier['claims'][1]['note'] = 'Dr Pat Example wrote the history.'
        lib.quarantine_dossier(dossier, admit_cited_names=True)
        self.assertNotIn('Pat Example', json.dumps({k: v for k, v in dossier.items() if k != 'personal_details_quarantine'}))
        self.assertFalse(any('admitted_by_rule' in item for item in dossier['personal_details_quarantine']['items']))

    def test_existing_quarantine_value_demotes_cover(self):
        dossier = self.dossier()
        dossier['personal_details_quarantine']['items'] = [
            {'kind': 'person_name', 'context_claim_id': None, 'value': 'Pat Example'}]
        dossier['personal_details_quarantine']['item_count'] = 1
        lib.quarantine_dossier(dossier, admit_cited_names=True)
        self.assertNotIn(NAME, dossier['claims'][0]['value'])
        self.assertFalse(any('admitted_by_rule' in item for item in dossier['personal_details_quarantine']['items']))

    def test_uncited_second_claim_recurrence_is_withheld(self):
        dossier = self.dossier()
        dossier['claims'][1]['note'] = "See also Rev'd Pat Example."
        lib.quarantine_dossier(dossier, admit_cited_names=True)
        self.assertIn(NAME, dossier['claims'][0]['value'])
        self.assertIn(NAME, dossier['claims'][0]['quoted_support'])
        self.assertNotIn(NAME, dossier['claims'][1]['note'])
        rule_items = [item for item in dossier['personal_details_quarantine']['items'] if 'admitted_by_rule' in item]
        self.assertEqual([(item['field'], item['start'], item['end']) for item in rule_items],
                         [('value', 18, 35), ('quoted_support', 20, 37)])

    def test_rule_items_cover_each_occurrence_and_source_name(self):
        dossier = self.dossier(value=f'opened under {NAME}, and {NAME}', quote=f'built under {NAME}')
        dossier['claims'][0]['source']['source_name'] = NAME
        lib.quarantine_dossier(dossier, admit_cited_names=True)
        rule_items = [item for item in dossier['personal_details_quarantine']['items'] if 'admitted_by_rule' in item]
        self.assertEqual([(item['field'], item['start']) for item in rule_items],
                         [('value', 13), ('value', 36), ('quoted_support', 12), ('source.source_name', 0)])
        lib.redact_quarantine(dossier)
        lib.bundle_quarantine(dossier)
        bundle = fixture('internal-review-bundle.json')
        bundle['dossier'] = dossier
        self.assertEqual(intake.validate_bundle(bundle), [])

    def test_fullwidth_recurrence_is_withheld_and_refused(self):
        dossier = self.dossier()
        dossier['place']['name'] = 'Ｐａｔ Ｅｘａｍｐｌｅ chapel'
        lib.quarantine_dossier(dossier, admit_cited_names=True)
        self.assertNotIn('Ｐａｔ Ｅｘａｍｐｌｅ', dossier['place']['name'])
        lib.redact_quarantine(dossier)
        lib.bundle_quarantine(dossier)
        bundle = fixture('internal-review-bundle.json')
        bundle['dossier'] = dossier
        self.assertEqual(intake.validate_bundle(bundle), [])
        bundle['dossier']['place']['name'] = 'Ｐａｔ Ｅｘａｍｐｌｅ chapel'
        self.assertTrue(intake.validate_bundle(bundle))

    def test_short_bare_name_is_not_admitted(self):
        dossier = self.dossier(value="opened 1891 under Rev'd Jo", quote="built in 1891 under Rev'd Jo")
        lib.quarantine_dossier(dossier, admit_cited_names=True)
        self.assertNotIn("Rev'd Jo", dossier['claims'][0]['value'])
        self.assertFalse(any('admitted_by_rule' in item for item in dossier['personal_details_quarantine']['items']))


class NoRuleRecordsTest(unittest.TestCase):
    """records without cited-name rule items keep main's detection, including its known
    cross-language gaps (docs/development/internal-agent-review.md, left to H1)."""

    def test_no_rule_bundle_keeps_main_detection(self):
        bundle = fixture('internal-review-bundle.json')
        bundle['dossier']['status_assessment']['basis'] = "Built by éRev'd Pat Example."
        self.assertEqual(intake.validate_bundle(bundle), [])
        self.assertEqual(lib.find_personal_details("Built by éRev'd Pat Example."), [])
        bundle = fixture('internal-review-bundle.json')
        bundle['dossier']['claims'][0]['value'] = "opened 1891 under Rev'd\u0085Pat Example"
        self.assertTrue(intake.validate_bundle(bundle))
