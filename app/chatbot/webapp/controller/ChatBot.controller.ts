import ResourceBundle from "sap/base/i18n/ResourceBundle";
import Column from "sap/m/Column";
import ColumnListItem from "sap/m/ColumnListItem";
import { Input$SubmitEvent } from "sap/m/Input";
import { ListBase$ItemPressEvent } from "sap/m/ListBase";
import { ListItemBase$PressEvent } from "sap/m/ListItemBase";
import MessageBox from "sap/m/MessageBox";
import MessageToast from "sap/m/MessageToast";
import StandardListItem from "sap/m/StandardListItem";
import Table from "sap/m/Table";
import Text from "sap/m/Text";
import Controller from "sap/ui/core/mvc/Controller";
import JSONModel from "sap/ui/model/json/JSONModel";
import Context from "sap/ui/model/odata/v4/Context";
import ODataListBinding from "sap/ui/model/odata/v4/ODataListBinding";
import ODataModel from "sap/ui/model/odata/v4/ODataModel";
import ResourceModel from "sap/ui/model/resource/ResourceModel";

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
        const i18nModel = this.getOwnerComponent()?.getModel("i18n") as ResourceModel;
        const resourceBundle = i18nModel.getResourceBundle() as ResourceBundle;
        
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
            message: `${resourceBundle.getText("intro")}`,
            questionExamples: [
                {
                    title: `${resourceBundle.getText("question1")}`,
                    icon: "sap-icon://sales-order"
                },
                {
                    title: `${resourceBundle.getText("question2")}`,
                    icon: "sap-icon://product"
                },
                {
                    title: `${resourceBundle.getText("question3")}`,
                    icon: "sap-icon://alert"
                },
                {
                    title: `${resourceBundle.getText("question4")}`,
                    icon: "sap-icon://business-objects-experience"
                },
                {
                    title: `${resourceBundle.getText("question5")}`,
                    icon: "sap-icon://money-bills"
                },
                {
                    title: `${resourceBundle.getText("question6")}`,
                    icon: "sap-icon://map"
                },
            ]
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
            MessageBox.error(error.toString());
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

    /**
     * Handler to copy the question into the clipboard
     * @param oEvent 
     */
    public onPressQuestionExample(oEvent: ListBase$ItemPressEvent) {
        const listItem = oEvent.getParameter("listItem") as StandardListItem;
        const value = listItem.getTitle();

        navigator.clipboard.writeText(value).then(function () {
            console.log('Async: Copying to clipboard was successful!');
            MessageToast.show('Copied to clipboard')
        }, function (err) {
            console.error('Async: Could not copy text: ', err);
        });
    }
}