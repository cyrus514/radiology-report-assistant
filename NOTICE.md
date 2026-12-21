# Sources and attribution

The [MIT license](LICENSE) covers the code and the original text of this project. It does not cover material that belongs to others. The RSNA template structure, the names of reporting systems and the linked publications stay under their owners' terms. If you reuse the templates, keep the RSNA attribution below and check RSNA's terms for your use.

The last field of each template in `library/templates/` lists source keys or `S` for a checklist without a link. The page links the sources it has. These templates have not been independently reviewed or endorsed.

| Level | Meaning |
| --- | --- |
| RSNA | The section structure is adapted from at least one RSNA reporting template. |
| Published standard | No RSNA template was used. The sections were written with the linked reporting standard, consensus or sample report as the guide. Some were read in full, others only as a summary. |
| Own checklist | No ready-made template was found. The sections are a standard checklist written for this tool. Any links are related reading, not the source. |

## RSNA

The section structure of the templates marked RSNA is based on the RSNA Radiology Reporting Templates developed at the Radiological Society of North America, Inc. (RSNA) by the RSNA Radiology Reporting Committee and its subspecialty subcommittees and is provided under license from RSNA.

They were shortened, merged, reworded and translated. RSNA has not reviewed or endorsed the result. RSNA stopped reviewing and publishing new templates in December 2022. The originals are at <https://radreport.org/>.

RadElement sets (<https://radelement.org/>) are linked as related data elements. They are not complete reports.

## Follow-up guidance

The last two fields of each rule in `library/recommendations.txt` record its basis and any source keys. The titles and links are in `library/guides.txt`. The rules cover selected situations. Matching ranks triggers by the number and length of the terms, without a preference by country.

| Basis | Meaning |
| --- | --- |
| G | Based on a guideline read in full. |
| S | From a summary of the guideline or linked publication. Details may be incomplete. |
| P | Usual practice. No guideline is claimed. |

These labels describe the source material used to prepare the rules. They do not certify the generated advice. Claude is asked to mark an exam suggested outside the rules as usual practice. Check the source, the clinical context and local standards before accepting a suggestion.

## Pictures

- The radiologist in `docs/images/hero.jpg` and `docs/images/people.jpg` is not a real person. The pictures were made with an AI image generator, and screenshots of the app were placed on the screens.
- The X-ray in `docs/images/hero.jpg` is [Anteroposterior glenoid (Grashey view) X-ray of a normal shoulder](https://commons.wikimedia.org/wiki/File:Anteroposterior_glenoid_(Grashey_view)_X-ray_of_a_normal_shoulder.jpg) by Mikael Häggström, from Wikimedia Commons, under [CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/). It is not the exam described in the sample report.

## Other sources

- RadShare (<https://radshare.net/templates>): used for comparison. Not an independently verified guideline.
- NDX Imaging (<https://ndximaging.com/radiology-reads/sample-reports/>): sample reports, used as illustrations of layout. No text was copied.
- Report Radiology (<https://report-radiology.com/>): linked only. Its terms don't allow bulk copying.
- The procedure templates do not use Society of Interventional Radiology report templates. Some cite its reporting guidance or adapt RSNA templates.
- BI-RADS, LI-RADS, PI-RADS, TI-RADS, O-RADS, Lung-RADS and the other RADS names belong to the American College of Radiology or their own publishers. Claude is asked to use category wording and category-specific rules only for a dictated category. The rules for adnexal cysts and aggressive bone lesions use O-RADS and Bone-RADS publications as a source without naming a category.
