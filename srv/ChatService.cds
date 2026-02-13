using {graphs.genai as db} from '../db/schema';

type MessageType {
    ts      : DateTime;
    content : String;
};

type Client {
    clienteId   : String;
    tipoCliente : String;
    nombre      : String;
    pedidoId    : String;
    fechaCompra : String;
}

type AIResponse {
    query: String;
    explanation: String;
    error: array of String;
    data: array of Client;
}

service ChatService {
    action sendMessage(message: MessageType) returns AIResponse;
}


annotate ChatService with @(requires: 'authenticated-user');
