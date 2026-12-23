import { expect, it } from "vitest";
import { validQtiDocument } from "../../../tests/fixtures/valid-qti-document.js";
import { createItemSession, parseQtiXml, validateQtiResponseVariables } from "./index.js";

const choices = ["A", "B", "C", "D"].map(
  (id) =>
    `<qti-simple-associable-choice identifier="${id}" match-max="1">${id}</qti-simple-associable-choice>`,
);
const gapChoices =
  '<qti-gap-text identifier="A" match-max="1">One</qti-gap-text><qti-gap-text identifier="C" match-max="1">Two</qti-gap-text>';
const banks = {
  "gap-match": `${gapChoices}<p>First <qti-gap identifier="B"/> then <qti-gap identifier="D"/>.</p>`,
  "graphic-gap-match": `<object data="map.svg" type="image/svg+xml" width="100" height="40"/>${gapChoices}<qti-associable-hotspot identifier="B" hotspot-label="First" shape="circle" coords="10,20,8" match-max="1"/><qti-associable-hotspot identifier="D" hotspot-label="Second" shape="circle" coords="50,20,8" match-max="1"/>`,
  associate: choices.join(""),
  match: `<qti-simple-match-set>${choices[0]}${choices[2]}</qti-simple-match-set><qti-simple-match-set>${choices[1]}${choices[3]}</qti-simple-match-set>`,
  "graphic-associate": `<object data="map.svg" type="image/svg+xml" width="100" height="40"/>${["A", "B", "C", "D"].map((id, i) => `<qti-associable-hotspot identifier="${id}" hotspot-label="${id}" shape="circle" coords="${10 + 20 * i},20,8" match-max="1"/>`).join("")}`,
};

function association(
  kind: keyof typeof banks,
  cardinality: string,
  maximum?: number,
  baseType = kind.endsWith("match") ? "directedPair" : "pair",
) {
  const limit = maximum === undefined ? "" : ` max-associations="${maximum}"`;
  return `<qti-assessment-item xmlns="http://www.imsglobal.org/xsd/imsqtiasi_v3p0" identifier="links" title="Make connections" time-dependent="false">
 <qti-response-declaration identifier="R" cardinality="${cardinality}" base-type="${baseType}"/>
 <qti-item-body><qti-${kind}-interaction response-identifier="R"${limit}>${banks[kind]}</qti-${kind}-interaction></qti-item-body>
 </qti-assessment-item>`;
}

function reject(xml: string, code: string) {
  const parsed = parseQtiXml(xml);
  expect(parsed.ok).toBe(false);
  expect(parsed.diagnostics).toContainEqual(expect.objectContaining({ code, severity: "error" }));
}

for (const kind of ["associate", "graphic-associate", "match"] as const) {
  it(`[ASI-PAIR-SHAPE] ${kind} accepts its pair type only with single or multiple cardinality`, () => {
    for (const cardinality of ["single", "multiple"]) {
      const { item } = validQtiDocument(association(kind, cardinality, 1));
      expect(
        validateQtiResponseVariables({
          item,
          responses: { R: cardinality === "single" ? "A B" : ["A B"] },
        }).ok,
      ).toBe(true);
      reject(
        association(kind, cardinality, 1, kind === "match" ? "pair" : "directedPair"),
        "interaction.baseType",
      );
    }
    reject(association(kind, "ordered", 1), "interaction.cardinality");
  });
}

it("[ASI-GRAPHIC-GAP-SHAPE] requires multiple directed pairs even at a maximum of one", () => {
  validQtiDocument(association("graphic-gap-match", "multiple", 1));
  reject(association("graphic-gap-match", "single", 1), "interaction.cardinality");
  reject(association("graphic-gap-match", "multiple", 1, "pair"), "interaction.baseType");
});

for (const kind of [
  "associate",
  "graphic-associate",
  "match",
  "gap-match",
  "graphic-gap-match",
] as const) {
  it.each([0, 2])(
    `[ASI-PAIR-CAPACITY] ${kind} maximum %i requires a multi-valued response`,
    (maximum) => {
      const { item } = validQtiDocument(association(kind, "multiple", maximum));
      expect(validateQtiResponseVariables({ item, responses: { R: ["A B", "C D"] } }).ok).toBe(
        true,
      );
      reject(association(kind, "single", maximum), "interaction.cardinality");
    },
  );
  it(`[ASI-PAIR-DEFAULT] ${kind} permits just one pair when the maximum is omitted`, () => {
    const { item } = validQtiDocument(association(kind, "multiple"));
    expect(validateQtiResponseVariables({ item, responses: { R: ["A B"] } }).ok).toBe(true);
    expect(validateQtiResponseVariables({ item, responses: { R: ["A B", "C D"] } })).toMatchObject({
      ok: false,
      diagnostics: [{ identifier: "R", code: "response.maximum" }],
    });
  });
}

function mapped(declaration: string, mapping: string, operator = "qti-map-response") {
  return `<qti-assessment-item xmlns="http://www.imsglobal.org/xsd/imsqtiasi_v3p0" identifier="mapping" title="Map a response" time-dependent="false">
 <qti-response-declaration identifier="R" ${declaration}>${mapping}</qti-response-declaration>
 <qti-outcome-declaration identifier="SCORE" cardinality="single" base-type="float"/>
 <qti-item-body><p>Map a response.</p></qti-item-body>
 <qti-response-processing><qti-set-outcome-value identifier="SCORE"><${operator} identifier="R"/></qti-set-outcome-value></qti-response-processing>
 </qti-assessment-item>`;
}
const ordinary =
  '<qti-mapping default-value="-1"><qti-map-entry map-key="A" mapped-value="2"/></qti-mapping>';
const areas =
  '<qti-area-mapping default-value="-1"><qti-area-map-entry shape="rect" coords="0,0,10,10" mapped-value="2"/></qti-area-mapping>';

it.each(["file", "duration"])("[ASI-MAP-DOMAIN] rejects ordinary mappings on %s", (type) => {
  reject(mapped(`cardinality="single" base-type="${type}"`, ordinary), "mapping.baseType");
});
it("[ASI-MAP-RECORD] rejects map-response over a record", () => {
  reject(mapped('cardinality="record"', ordinary), "mapping.cardinality");
});
it.each(["string", "identifier", "integer"])(
  "[ASI-AREA-DOMAIN] rejects area mappings on %s",
  (type) => {
    reject(
      mapped(`cardinality="single" base-type="${type}"`, areas, "qti-map-response-point"),
      "areaMapping.baseType",
    );
  },
);

it.each([
  ["qti-map-response", areas],
  ["qti-map-response-point", ordinary],
])("[ASI-MAP-REQUIRED] %s needs its own mapping", (operator, wrong) => {
  const point = 'cardinality="single" base-type="point"';
  reject(mapped(point, "", operator), "processing.mapping.required");
  reject(
    mapped(point, wrong.replace('map-key="A"', 'map-key="2 2"'), operator),
    "processing.mapping.required",
  );
});

it.each(["multiple", "ordered"])(
  "[ASI-MAP-BOUNDS] %s totals apply defaults and bounds after summation",
  (cardinality) => {
    const mapping = `<qti-mapping lower-bound="-1" upper-bound="2" default-value="-0.5">
 <qti-map-entry map-key="A" mapped-value="3"/>
 <qti-map-entry map-key="B" mapped-value="-1.5"/>
 </qti-mapping>`;
    const session = createItemSession(
      validQtiDocument(mapped(`cardinality="${cardinality}" base-type="identifier"`, mapping)),
    );
    for (const [response, score] of [
      [["A"], 2],
      [["B"], -1],
      [["A", "B"], 1.5],
      [["B", "A"], 1.5],
      [["A", "B", "C", "C"], 1],
      [["C", "D"], -1],
    ] as const) {
      expect(session.respond("R", [...response])).toEqual([]);
      expect(session.score()).toMatchObject({ diagnostics: [], outcomes: { SCORE: score } });
    }
  },
);

it.each(["multiple", "ordered"])(
  "[ASI-MAP-DIRECTION] %s mappings distinguish reversed directed pairs",
  (cardinality) => {
    const mapping =
      '<qti-mapping default-value="-2"><qti-map-entry map-key="A B" mapped-value="3"/></qti-mapping>';
    const session = createItemSession(
      validQtiDocument(mapped(`cardinality="${cardinality}" base-type="directedPair"`, mapping)),
    );
    for (const [values, score] of [
      [["A B"], 3],
      [["B A"], -2],
      [["A B", "B A", "A B"], 1],
    ] as const) {
      expect(session.respond("R", [...values])).toEqual([]);
      expect(session.score()).toMatchObject({ diagnostics: [], outcomes: { SCORE: score } });
    }
  },
);

it.each([
  [
    "qti-map-response",
    '<qti-mapping><qti-map-entry map-key="5 5" mapped-value="2"/></qti-mapping>',
  ],
  [
    "qti-map-response-point",
    '<qti-area-mapping><qti-area-map-entry shape="rect" coords="0,0,10,10" mapped-value="2"/></qti-area-mapping>',
  ],
])(
  "[ASI-MAP-DEFAULT] %s uses zero when a point has no entry and no default is authored",
  (operator, mapping) => {
    const session = createItemSession(
      validQtiDocument(mapped('cardinality="single" base-type="point"', mapping, operator)),
    );
    expect(session.respond("R", "5 5")).toEqual([]);
    expect(session.score()).toMatchObject({ diagnostics: [], outcomes: { SCORE: 2 } });
    expect(session.respond("R", "20 20")).toEqual([]);
    expect(session.score()).toMatchObject({ diagnostics: [], outcomes: { SCORE: 0 } });
  },
);
