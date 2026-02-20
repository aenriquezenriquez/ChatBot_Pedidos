namespace graphs.genai;
using { cuid, managed } from '@sap/cds/common';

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

entity File : cuid, managed {
    fileName: String;
    mediaType: String;
    content: LargeBinary @Core.MediaType: mediaType;
}