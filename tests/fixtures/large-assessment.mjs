// Synthetic MIT assessment. Each four-item block earns 1.3 points, 0.3 in category "entry".
export function largeAssessmentXml(count) {
  const sections = [];
  for (let start = 0; start < count; start += 20) {
    const refs = [];
    for (let i = start; i < Math.min(count, start + 20); i++) {
      refs.push(
        `<qti-assessment-item-ref identifier="I${i}" href="items/${i}.xml" category="${i % 4 < 2 ? "entry" : "other"}"/>`,
      );
    }
    sections.push(
      `<qti-assessment-section identifier="S${start}" title="Section ${start}" visible="true">${refs.join("")}</qti-assessment-section>`,
    );
  }
  return `<qti-assessment-test xmlns="http://www.imsglobal.org/xsd/imsqtiasi_v3p0" identifier="large" title="Large assessment">
    <qti-outcome-declaration identifier="TOTAL" cardinality="single" base-type="float"/>
    <qti-outcome-declaration identifier="ENTRY" cardinality="single" base-type="float"/>
    <qti-test-part identifier="part" navigation-mode="linear" submission-mode="individual">${sections.join("")}</qti-test-part>
    <qti-outcome-processing>
      <qti-set-outcome-value identifier="TOTAL"><qti-sum><qti-test-variables variable-identifier="SCORE"/></qti-sum></qti-set-outcome-value>
      <qti-set-outcome-value identifier="ENTRY"><qti-sum><qti-test-variables variable-identifier="SCORE" include-category="entry"/></qti-sum></qti-set-outcome-value>
    </qti-outcome-processing>
  </qti-assessment-test>`;
}
