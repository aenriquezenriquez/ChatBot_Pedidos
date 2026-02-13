using { graphs.genai as db } from '../db/schema';

service GraphService {
    entity Subject as projection on db.Subject;
    entity Object as projection on db.Object;
    entity Predicate as projection on db.Predicate;
    function testConn() returns String;
    action searchTriples(query: array of String) returns CleanResponse;
    action expandNode(uri: String) returns array of Node;
}

type CleanResponse: {
    head: {
        vars: array of String;
    };
    results: {
        bindings: array of Binding;
    }
}

type Binding: {
    SUBJECT:  Node;
    OBJECT:  Node;
    PREDICATE:  Node;
}

type Node: {
    type: String;
    value: String;
    label: String;
}