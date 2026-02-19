namespace graphs.genai;
using { cuid } from '@sap/cds/common';

@cds.persistence.skip
entity Subject {
    key value: String;
    type: String;
    label: String;
}

@cds.persistence.skip
entity Object {
    key value: String;
    type: String;
    label: String;
}

@cds.persistence.skip
entity Predicate {
    key value: String;
    type: String;
    label: String;
}

@cds.persistence.skip
entity File : cuid {
    fileName: String;
    mediaType: String;
    content: LargeBinary @Core.MediaType: mediaType;
}