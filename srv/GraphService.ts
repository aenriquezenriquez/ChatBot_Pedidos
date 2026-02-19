import cds from '@sap/cds';
const LOG = cds.log("logger");

interface HanaResponse {
    HEADERS: string;
    RESPONSE: string;
}

type Var = 'SUBJECT' | 'PREDICATE' | 'OBJECT';

interface CleanResponse {
    head: {
        vars: Var[];
    };
    results: {
        bindings: Binding[];
    }
}

interface Binding {
    SUBJECT?: Node;
    OBJECT?: Node;
    PREDICATE?: Node;
}

interface Node {
    type: string;
    value: string;
}

/**
 * Helper to transform URI to readable label
 * @param uri 
 * @returns 
 */
function short(uri: string) {
    return uri.split(/[\/#]/).pop();
}

export class GraphService extends cds.ApplicationService {
    async init() {
        const db = await cds.connect.to('db');

        this.on('testConn', async (req) => {
            const db = await cds.connect.to('db');
            const tx = db.tx(req);

            const sparql = `CALL SPARQL_EXECUTE('
                SELECT ?SUBJECT ?PREDICATE ?OBJECT
                FROM <pedidos_rdf>
                WHERE { ?SUBJECT ?PREDICATE ?OBJECT . }
            ', 'Accept: application/sparql-results+json', ?, ?)`;

            // Ejecución usando SPARQL_EXECUTE (HANA Knowledge Graph)
            const result = await tx.run(sparql);

            // Aquí parseas el JSON devuelto (en formato SPARQL Query Results)
            LOG.info(result);
            return result;
        });

        /**
         * Fill the Subject table
         */
        this.on('READ', 'Subject', async (req) => {
            try {
                const tx = db.tx(req);
                const sujetos = `CALL SPARQL_EXECUTE('
                    PREFIX rdf: <http://www.w3.org/1999/02/22-rdf-syntax-ns#>
                    PREFIX pedidos: <http://www.semanticweb.org/lmartinmanguero/ontologies/2025/12/pedidos/>

                    SELECT DISTINCT ?SUBJECT
                    FROM <pedidos_rdf>
                    WHERE {
                        ?SUBJECT pedidos:cif "67486410V" .
                    }
                    LIMIT 100
                    ',
                    'Accept: application/sparql-results+json',
                    ?, ?
                );`;
                const result: HanaResponse = await tx.run(sujetos);

                if (!result) return [];

                const cleanResponse: CleanResponse = JSON.parse(result.RESPONSE);

                return cleanResponse.results.bindings.map((binding: Binding) => {
                    return {
                        type: binding.SUBJECT?.type || null,
                        value: binding.SUBJECT?.value || null,
                        label: binding.SUBJECT?.value ? short(binding.SUBJECT?.value) : null
                    }
                })
            } catch (error) {
                LOG.error(error);
            }
        });

        /**
         * Fill the Object table
         */
        this.on('READ', 'Object', async (req) => {
            try {
                const tx = db.tx(req);
                const sujetos = `CALL SPARQL_EXECUTE('
                    PREFIX rdf: <http://www.w3.org/1999/02/22-rdf-syntax-ns#>

                    SELECT DISTINCT ?OBJECT
                    FROM <pedidos_rdf>
                    WHERE {
                    ?S ?P ?OBJECT .
                    FILTER(isURI(?OBJECT))
                    }
                    LIMIT 100
                    ',
                    'Accept: application/sparql-results+json',
                    ?, ?
                );`;
                const result: HanaResponse = await tx.run(sujetos);

                if (!result) return [];

                const cleanResponse: CleanResponse = JSON.parse(result.RESPONSE);

                return cleanResponse.results.bindings.map((binding: Binding) => {
                    return {
                        type: binding.OBJECT?.type || null,
                        value: binding.OBJECT?.value || null,
                        label: binding.OBJECT?.value ? short(binding.OBJECT?.value) : null
                    }
                })
            } catch (error) {
                LOG.error(error);
            }
        });

        /**
         * Fill the predicate table
         */
        this.on('READ', 'Predicate', async (req) => {
            try {
                const tx = db.tx(req);
                const sujetos = `CALL SPARQL_EXECUTE('
                    PREFIX rdf: <http://www.w3.org/1999/02/22-rdf-syntax-ns#>

                    SELECT DISTINCT ?PREDICATE
                    FROM <pedidos_rdf>
                    WHERE {
                    ?S ?PREDICATE ?O .
                    }
                    LIMIT 100
                    ',
                    'Accept: application/sparql-results+json',
                    ?, ?
                );`;
                const result: HanaResponse = await tx.run(sujetos);

                if (!result) return [];

                const cleanResponse: CleanResponse = JSON.parse(result.RESPONSE);

                return cleanResponse.results.bindings.map((binding: Binding) => {
                    return {
                        type: binding.PREDICATE?.type || null,
                        value: binding.PREDICATE?.value || null,
                        label: binding.PREDICATE?.value ? short(binding.PREDICATE?.value) : null
                    }
                })
            } catch (error) {
                LOG.error(error);
            }
        });

        this.on('searchTriples', async (req) => {
            try {
                const tx = db.tx(req);
                const parameters = req.data?.query;

                if (!parameters || parameters.length !== 3) {
                    throw new Error("Expected [subject, predicate, object]");
                }

                const [subject, predicate, object] = parameters;

                const sBind = subject ? `BIND(<${subject}> AS ?SUBJECT)` : '';
                const pBind = predicate ? `BIND(<${predicate}> AS ?PREDICATE)` : '';
                const oBind = object ? `BIND(<${object}> AS ?OBJECT)` : '';

                const sparql = `
                    CALL SPARQL_EXECUTE('
                        PREFIX rdf: <http://www.w3.org/1999/02/22-rdf-syntax-ns#>

                        SELECT ?SUBJECT ?PREDICATE ?OBJECT
                        FROM <pedidos_rdf>
                        WHERE {
                            ${sBind}
                            ${pBind}
                            ${oBind}

                            ?SUBJECT ?PREDICATE ?OBJECT .
                        }
                        LIMIT 50
                    ',
                    'Accept: application/sparql-results+json',
                    ?, ?
                );
                `;

                const result: HanaResponse = await tx.run(sparql);
                const cleanResponse: CleanResponse = JSON.parse(result.RESPONSE);

                return cleanResponse;

            } catch (error) {
                LOG.error(error);
                throw error;
            }
        });

        this.on('expandNode', async (req) => {
            try {
                const tx = db.tx(req);
                const uri = req.data?.uri;

                if (!uri) {
                    throw new Error("URI is required");
                }

                if (!uri.startsWith("http")) {
                   throw new Error("Invalid URI");
                }

                const sparql = `
                    CALL SPARQL_EXECUTE('
                        SELECT ?SUBJECT ?PREDICATE ?OBJECT
                        FROM <pedidos_rdf>
                        WHERE {
                            {
                                BIND(<${uri}> AS ?SUBJECT)
                                FILTER(isURI(?SUBJECT))
                                ?SUBJECT ?PREDICATE ?OBJECT .
                            }
                            UNION
                            {
                                BIND(<${uri}> AS ?OBJECT)
                                FILTER(isURI(?OBJECT))
                                ?SUBJECT ?PREDICATE ?OBJECT .
                            }
                        }
                        LIMIT 100
                    ',
                    'Accept: application/sparql-results+json',
                    ?, ?
                );
                `;

                const result: HanaResponse = await tx.run(sparql);
                const clean: CleanResponse = JSON.parse(result.RESPONSE);

                return clean;

            } catch (error) {
                LOG.error(error);
                throw error;
            }
        });



        return super.init()
    }
}
