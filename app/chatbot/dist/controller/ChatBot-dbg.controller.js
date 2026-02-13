sap.ui.define(["sap/m/MessageBox", "sap/ui/core/mvc/Controller", "sap/ui/model/json/JSONModel"], function (MessageBox, Controller, JSONModel) {
  "use strict";

  /**
   * @namespace chatbot.controller
   */
  const ChatBot = Controller.extend("chatbot.controller.ChatBot", {
    /*eslint-disable @typescript-eslint/no-empty-function*/onInit: function _onInit() {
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
    },
    /**
     * onChatEnter
     */
    onChatEnter: async function _onChatEnter(oEvent) {
      const view = this.getView();
      view?.setBusy(true);
      try {
        const AIResponseModel = view?.getModel("AIResponse");
        const value = oEvent.getParameter("value");
        const input = oEvent.getSource();
        if (!value) return;
        const chatHistoryModel = this.getView()?.getModel("chatHistory");
        const chatArray = chatHistoryModel.getData();
        chatArray.push({
          text: value,
          ts: new Date()
        });
        chatHistoryModel.setData(chatArray);
        input.setValue("");
        const oDataModel = this.getView()?.getModel();
        const oActionODataContextBinding = oDataModel.bindContext("/sendMessage(...)");
        oActionODataContextBinding.setParameter("message", {
          content: value,
          ts: new Date().toISOString().replace('Z', '').split('.')[0]
        });
        await oActionODataContextBinding.invoke();
        const result = oActionODataContextBinding.getBoundContext().getObject();
        if (result) {
          AIResponseModel.setData(result);
          AIResponseModel.setProperty("/hasData", result.query && result.explanation && !(result.error && result.error.length) ? true : false);
          const keys = Object.keys(result.data && result.data.length ? result.data[0] : []);
          (view?.getModel("resultColumns")).setData(keys);
        }
      } catch (error) {
        console.error(error);
        MessageBox.error(error.cause);
      } finally {
        view?.setBusy(false);
      }
    },
    onDateFormatter: function _onDateFormatter(date) {
      return date.toDateString();
    },
    hasHistory: function _hasHistory(chatHistory) {
      return !!chatHistory;
    }
  });
  return ChatBot;
});
//# sourceMappingURL=ChatBot-dbg.controller.js.map
