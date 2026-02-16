import cds from '@sap/cds'
import {
	OrchestrationClient,
} from "@sap-ai-sdk/orchestration";
import { isJsonString, short } from '../utils/Utils';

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

interface OntologyCache {
	timestamp: number;
	content: string;
	expirationTime: number;
}

const CHAT_TTL_MS = 40 * 60 * 1000; // 40 minutosº
const A_DAY = 1000 * 60 * 60 * 24 // Un día entero
const chatMemory = new Map<string, ChatSession>();
const LOG = cds.log("logger");
const ontologyCache = new Map<string, OntologyCache>();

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
async function getOntology(tx: cds.Transaction, query: string) {
	const result = await tx.run(query);
	LOG.info("Query ejecutada y obtenidos un total de: " + result.length + " resultados");
	return result;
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

/**
 * Function to get cached ontology or make a new query to retrieve it
 * @param tx 
 * @param ontologyKey 
 * @returns ontology stringified
 */
async function getCachedOntology(tx: cds.Transaction, ontologyKey: string): Promise<string> {
	const cachedOntology = ontologyCache.get(ontologyKey);
	const isOntologyExpired = Date.now() - (cachedOntology?.timestamp || 0) > (cachedOntology?.expirationTime || 0);

	if (!cachedOntology || isOntologyExpired) {
		LOG.info("Ejecutando query para: " + ontologyKey);
		let ontology;
		switch (ontologyKey) {
			case "ontologyClasses":
				ontology = await getOntology(tx, ontologyClassesQuery);
				break;
			case "ontologyProperties":
				ontology = await getOntology(tx, ontologyDataPropertiesQuery);
				break;
			case "ontologyInstances":
				ontology = await getOntology(tx, ontologyInstancesQuery);
				break;
			case "ontologyRelations":
				ontology = await getOntology(tx, ontologyRelationsQuery);
				break;
		}

		if (!ontology || !ontology.length) throw new Error("No ontology found");

		let parsedOnt = stringify(ontology);
		parsedOnt = replaceOntologyString(parsedOnt);

		ontologyCache.set(ontologyKey, {
			timestamp: Date.now(),
			content: parsedOnt,
			expirationTime: A_DAY
		});

		return parsedOnt;
	} else {
		LOG.info("Recuperando " + ontologyKey + " de la caché...");
		return cachedOntology.content;
	}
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

				const ontologyClasses = await getCachedOntology(tx, "ontologyClasses");
				const ontologyProperties = await getCachedOntology(tx, "ontologyProperties");
				const ontologyRelations = await getCachedOntology(tx, "ontologyRelations");
				const ontologyInstances = await getCachedOntology(tx, "ontologyInstances");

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
						ontologyClasses,
						ontologyDProperties: ontologyProperties,
						ontologyRelations,
						ontologyInstances
					},
					messages: [
						{
							role: "user",
							content: "Answer the question: {{?message}}"
						}
					],
					messagesHistory: llmMessages
				});

				const content = response.getContent();
				if (!content) throw new Error("No content available for the selected query");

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

				if (!isJsonString(cleaned)) {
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
