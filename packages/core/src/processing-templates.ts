export type ResponseProcessingTemplateKind = "matchCorrect" | "mapResponse" | "mapResponsePoint";

// QTI 3 packages use both the current PURL and the older IMS template location.
// The empty prefix preserves the library's short identifiers.
const templatePrefixes = [
  "https://purl.imsglobal.org/spec/qti/v3p0/rptemplates/",
  "http://purl.imsglobal.org/spec/qti/v3p0/rptemplates/",
  "https://www.imsglobal.org/question/qti_v3p0/rptemplates/",
  "http://www.imsglobal.org/question/qti_v3p0/rptemplates/",
  "",
];
const templates = new Map<string, ResponseProcessingTemplateKind>();
for (const [name, kind] of [
  ["match_correct", "matchCorrect"],
  ["map_response", "mapResponse"],
  ["map_response_point", "mapResponsePoint"],
] as const) {
  for (const prefix of templatePrefixes) {
    templates.set(prefix + name, kind);
    templates.set(prefix + name + ".xml", kind);
  }
}

export function responseProcessingTemplateKind(
  template: string,
): ResponseProcessingTemplateKind | undefined {
  return templates.get(template);
}
