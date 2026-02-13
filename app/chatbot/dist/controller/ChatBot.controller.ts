import Column from "sap/m/Column";
import ColumnListItem from "sap/m/ColumnListItem";
import { Input$SubmitEvent } from "sap/m/Input";
import MessageBox from "sap/m/MessageBox";
import Table from "sap/m/Table";
import Text from "sap/m/Text";
import Controller from "sap/ui/core/mvc/Controller";
import JSONModel from "sap/ui/model/json/JSONModel";
import Context from "sap/ui/model/odata/v4/Context";
import ODataListBinding from "sap/ui/model/odata/v4/ODataListBinding";
import ODataModel from "sap/ui/model/odata/v4/ODataModel";

interface Message {
    text: string;
    ts: Date;
}

interface ModelResponse {
    data: string[];
    query: string;
    explanation: string;
    error: string[];
    hasData: boolean;
}

/**
 * @namespace chatbot.controller
 */
export default class ChatBot extends Controller {

    /*eslint-disable @typescript-eslint/no-empty-function*/
    public onInit(): void {
        this.getView()?.setModel(new JSONModel([]), "chatHistory");
        this.getView()?.setModel(new JSONModel([]), "resultColumns");
        this.getView()?.setModel(new JSONModel({
            data: [],
            query: null,
            explanation: null,
            error: [],
            hasData: false
        }), "AIResponse");
        this.getView()?.setModel(new JSONModel({
            chatInput: null
        }), "chatModel");
        this.getView()?.setModel(new JSONModel({
            message: `Hello! I am your assistant for order and customer inquiries. I can help you extract information from the system using natural language.

            I can answer questions such as:

            * "What are the orders for customer X?"
            * "What products has Juan García purchased?"
            * "Give me the customers with high risk"
            * "What are the 10 best-selling products this month?"
            * "How much has customer 12345 been billed?"
            * "What orders are there in Madrid?"

            For each question, I will provide the exact SQL/SPARQL query you need to execute in SAP HANA.

            What information would you like to look up?`   
        }), "welcomeMessage");
    }

    /**
     * onChatEnter
     */
    public async onChatEnter(oEvent: Input$SubmitEvent) {
        const view = this.getView();
        view?.setBusy(true);

        try {
            const AIResponseModel = view?.getModel("AIResponse") as JSONModel;
            const value = oEvent.getParameter("value") as string;
            const input = oEvent.getSource();

            if (!value) return;

            const chatHistoryModel = this.getView()?.getModel("chatHistory") as JSONModel;
            const chatArray = chatHistoryModel.getData() as Message[];
            chatArray.push({
                text: value,
                ts: new Date()
            });
            chatHistoryModel.setData(chatArray);
            input.setValue("");

            const oDataModel = this.getView()?.getModel() as ODataModel;
            const oActionODataContextBinding = oDataModel.bindContext("/sendMessage(...)");
            oActionODataContextBinding.setParameter("message", {
                content: value,
                ts: new Date().toISOString().replace('Z', '').split('.')[0]
            });
            await oActionODataContextBinding.invoke();
            const result = oActionODataContextBinding.getBoundContext().getObject() as ModelResponse;
            if (result) {
                AIResponseModel.setData(result);
                AIResponseModel.setProperty("/hasData", (result.query && result.explanation && !(result.error && result.error.length)) ? true : false);
                const keys: string[] = Object.keys((result.data && result.data.length) ? result.data[0] : []);
                (view?.getModel("resultColumns") as JSONModel).setData(keys);
            }
        } catch (error: any) {
            console.error(error);
            MessageBox.error(error.cause);
        } finally {
            view?.setBusy(false);
        }
    }

    public onDateFormatter(date: Date) {
        return date.toDateString();
    }

    public hasHistory(chatHistory: string[]) {
        return !!chatHistory;
    }
}