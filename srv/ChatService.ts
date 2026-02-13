import cds from '@sap/cds'
import {
	OrchestrationClient,
} from "@sap-ai-sdk/orchestration";
import { isJsonString } from '../utils/Utils';
import { PromptTemplateListResponse, PromptTemplatesApi } from '@sap-ai-sdk/prompt-registry';

interface ModelReponse {
	query: string | null;
	error: string[] | null;
	explanation: string | null;
	data?: any[];
}

interface ChatMessage {
	role: "user" | "assistant" | "system";
	content: string;
	timestamp: number;
};

interface ChatSession {
	messages: ChatMessage[];
	lastAccess: number;
};

const CHAT_TTL_MS = 10 * 60 * 1000; // 10 minutos
const chatMemory = new Map<string, ChatSession>();
const LOG = cds.log("logger");

const orchestrationClient = new OrchestrationClient({
	name: "Hospitent_prompt_Sonnet",
	scenario: "orchestration",
	version: "latest"
});

const ontologyClassesQuery: string = `SELECT * FROM SPARQL_TABLE('
	PREFIX rdf: <http://www.w3.org/1999/02/22-rdf-syntax-ns#>
	PREFIX rdfs: <http://www.w3.org/2000/01/rdf-schema#>
	PREFIX owl: <http://www.w3.org/2002/07/owl#>
	PREFIX pedidos: <http://www.semanticweb.org/lmartinmanguero/ontologies/2025/12/pedidos/>
	
	SELECT *
	FROM <pedidos>
	WHERE {
		?s a owl:Class ;
			?p ?o .
		FILTER(!isBlank(?s) && !isBlank(?o))
	}
	ORDER BY ?s
');`;

const ontologyDataPropertiesQuery: string = `SELECT * FROM SPARQL_TABLE('
	PREFIX rdf: <http://www.w3.org/1999/02/22-rdf-syntax-ns#>
	PREFIX rdfs: <http://www.w3.org/2000/01/rdf-schema#>
	PREFIX owl: <http://www.w3.org/2002/07/owl#>
	PREFIX pedidos: <http://www.semanticweb.org/lmartinmanguero/ontologies/2025/12/pedidos/>
	
	SELECT *
	FROM <pedidos>
	WHERE {
		?s a owl:DatatypeProperty ;
			?p ?o .
	}
	ORDER BY ?s
');`;

const ontologyRelationsQuery: string = `SELECT * FROM SPARQL_TABLE('
    PREFIX rdf: <http://www.w3.org/1999/02/22-rdf-syntax-ns#>
    PREFIX rdfs: <http://www.w3.org/2000/01/rdf-schema#>
    PREFIX owl: <http://www.w3.org/2002/07/owl#>
    PREFIX pedidos: <http://www.semanticweb.org/lmartinmanguero/ontologies/2025/12/pedidos/>
    
    SELECT *
    FROM <pedidos>
    WHERE {
        ?s a ?relationType ;
            ?p ?o
        FILTER(?relationType = owl:ObjectProperty || ?relationType = owl:FunctionalProperty)
    }
    ORDER BY ?s
');`;

const ontologyInstancesQuery: string = `SELECT * FROM SPARQL_TABLE('
	PREFIX rdf: <http://www.w3.org/1999/02/22-rdf-syntax-ns#>
	PREFIX rdfs: <http://www.w3.org/2000/01/rdf-schema#>
	PREFIX owl: <http://www.w3.org/2002/07/owl#>
	PREFIX pedidos: <http://www.semanticweb.org/lmartinmanguero/ontologies/2025/12/pedidos/>
	
	SELECT *
	FROM <pedidos>
	WHERE {
		?s a owl:NamedIndividual ;
			?p ?o
	}
	ORDER BY ?s
');`
		


/**
 * Pasando un sessionId, nos devuelve
 * su historial de chat en sesion
 * @param sessionId 
 * @returns la sesión
 */
function getSession(sessionId: string): ChatSession {
	const now = Date.now();

	let session = chatMemory.get(sessionId);

	if (!session) {
		session = { messages: [], lastAccess: now };
		chatMemory.set(sessionId, session);
	}

	session.lastAccess = now;
	return session;
}

/**
 * Función que borra el historial de chat cuando expira
 * a los 10 minutos
 */
function cleanupExpiredSessions() {
	const now = Date.now();
	for (const [key, session] of chatMemory.entries()) {
		if (now - session.lastAccess > CHAT_TTL_MS) {
			chatMemory.delete(key);
		}
	}
}

/**
 * Función para traer la ontología
 * Se usa con la query para pasarle un tipo de ontología (classes, properties, instances...)
 * @param tx 
 * @param query 
 * @returns 
 */
async function getOntology(tx: any, query: string) {
	try {
		const result = await tx.run(query);
		LOG.info("Query ejecutada y obtenidos un total de: " + result.length + " resultados");
		return result;
	} catch (error) {
		LOG.error(error);
		throw error;
	}
}

/**
 * Pasamos a string el restultado de las queries de ontología
 * para pasarselo al modelo
 * @param arr 
 * @returns El array en string
 */
function stringify(arr: any[]) {
	let finalStr = "";

	for (let i = 0; i < arr.length; i++) {
		const triple = arr[i];
		let str = "(";

		for (const s in triple) {
			str += triple[s];
			if (s !== "o") str += ",";
		}
		str += ")"

		finalStr += str;
	}

	return finalStr;
}

function replaceOntologyString(ontologyString: string): string {
	ontologyString = ontologyString.replaceAll("http://www.w3.org/1999/02/22-rdf-syntax-ns#", "rdf:");
	ontologyString = ontologyString.replaceAll("http://www.w3.org/2000/01/rdf-schema#", "rdfs:");
	ontologyString = ontologyString.replaceAll("http://www.w3.org/2002/07/owl#", "owl:");
	ontologyString = ontologyString.replaceAll("http://www.semanticweb.org/lmartinmanguero/ontologies/2025/12/pedidos/", "pedidos:");
	ontologyString = ontologyString.replaceAll("http://www.w3.org/2001/XMLSchema#", "xsd:");

	return ontologyString;
}

export class ChatService extends cds.ApplicationService {
	async init() {
		const db = await cds.connect.to('db');

		/**
		 * Borrar el historial de chats chequeando cada minuto si expiró
		 */
		setInterval(() => {
			cleanupExpiredSessions();
		}, 60_000); // cada 1 minuto

		/**
		 * Send Message handler
		 */
		this.on("sendMessage", async (req) => {
			try {
				const sessionId = req.user.id;
				const messageContent = req.data.message?.content;
				const tx = db.tx(req);

				LOG.info("Ejecutando serie de queries para obtener la ontología");

				LOG.info("Ejecutando query ontology classes");
				const ontologyClasses = await getOntology(tx, ontologyClassesQuery);
				let parsedOntologyClasses = stringify(ontologyClasses);
				parsedOntologyClasses = replaceOntologyString(parsedOntologyClasses);

				LOG.info("Ejecutando query ontology properties");
				const ontologyDProperties = await getOntology(tx, ontologyDataPropertiesQuery);
				let parsedOntologyDProperties = stringify(ontologyDProperties);
				parsedOntologyDProperties = replaceOntologyString(parsedOntologyDProperties);
			
				LOG.info("Ejecutando query ontology relations");
				const ontologyRelations = await getOntology(tx, ontologyRelationsQuery);
				let parsedOntologyRelations = stringify(ontologyRelations);
				parsedOntologyRelations = replaceOntologyString(parsedOntologyRelations);
				
				LOG.info("Ejecutando query ontology instances");
				const ontologyInstances = await getOntology(tx, ontologyInstancesQuery);
				let parsedOntologyInstances = stringify(ontologyInstances);
				parsedOntologyInstances = replaceOntologyString(parsedOntologyInstances);

				const session = getSession(sessionId);
				session.messages.push({
					role: "user",
					content: messageContent,
					timestamp: Date.now()
				});

				const llmMessages = session.messages.map(m => ({
					role: m.role,
					content: m.content
				}));
				
				LOG.info("Eviando pregunta al orquestador: " + messageContent);
				const response = await orchestrationClient.chatCompletion({
					placeholderValues: {
						message: messageContent,
						ontologyClasses: parsedOntologyClasses,
						ontologyDProperties: parsedOntologyDProperties,
						ontologyRelations: parsedOntologyRelations,
						ontologyInstances: parsedOntologyInstances,
					},
					messages: [
						{
							role: "user",
							content:  "Answer the question: {{?message}}"
						}
					],
					messagesHistory: llmMessages
				});

				const content = response.getContent();
				if (!content) return "Ok";

				const cleaned = content.replace(/^```json\s*/i, '').replace(/\s*```$/, '');

				// Guardamos la respuesta del assistant
				session.messages.push({
					role: "assistant",
					content: cleaned,
					timestamp: Date.now()
				});

				const DTO: ModelReponse = {
					query: null,
					error: null,
					explanation: null,
					data: []
				}

				if(!isJsonString(cleaned)) {
					DTO.explanation = cleaned;
					return DTO;
				}
				
				const parsedResponse = JSON.parse(cleaned) as ModelReponse;
				DTO.query = parsedResponse.query;
				DTO.error = parsedResponse.error;
				DTO.explanation = parsedResponse.explanation;

				if (parsedResponse.error && parsedResponse.error.length) {
					return DTO;
				}
	
				// Ejecución usando SPARQL_EXECUTE (HANA Knowledge Graph)
				let result;
				if (parsedResponse.query) {
					LOG.info("Ejecutando query: " + parsedResponse.query);
					result = await tx.run(parsedResponse.query);
				}

				DTO.data = result;

				return DTO;
			} catch (error) {
				LOG.error(error);
				throw error;
			}
		});

		return super.init()
	}

}
