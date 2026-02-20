import URLListValidator from "sap/base/security/URLListValidator";
import BusyDialog, { BusyDialog$CloseEvent } from "sap/m/BusyDialog";
import Button, { Button$PressEvent } from "sap/m/Button";
import Image from "sap/m/Image";
import MessageBox from "sap/m/MessageBox";
import MessageToast from "sap/m/MessageToast";
import Table from "sap/m/Table";
import Controller from "sap/ui/core/mvc/Controller";
import Filter from "sap/ui/model/Filter";
import JSONModel from "sap/ui/model/json/JSONModel";
import Context from "sap/ui/model/odata/v4/Context";
import ODataListBinding from "sap/ui/model/odata/v4/ODataListBinding";
import ODataModel from "sap/ui/model/odata/v4/ODataModel";
import FileUploader, { FileUploader$ChangeEvent, FileUploader$UploadCompleteEvent } from "sap/ui/unified/FileUploader";

/**
 * @namespace mediaupload.controller
 */
export default class MediaUpload extends Controller {
    private fileUploader: FileUploader;
    private oDataModel: ODataModel;
    private busyDialog: BusyDialog;

    /*eslint-disable @typescript-eslint/no-empty-function*/
    public onInit(): void {
        URLListValidator.add("blob"); // Override URLListaValidator to accept blobs
        this.fileUploader = this.byId("fileUploader") as FileUploader;
        this.oDataModel = this.getOwnerComponent()?.getModel() as ODataModel;

        this.getView()?.setModel(new JSONModel({
            file: {
                fileName: null,
                type: null,
                url: null,
                realType: null
            }
        }), "fileModel");

        this.fileUploader
            .attachUploadComplete(this.uploadCompleted, this)
            .attachUploadStart((oEvent: FileUploader$UploadCompleteEvent) => {
                console.log("Upload Started");
            }, this)
            .attachUploadProgress((oEvent: FileUploader$UploadCompleteEvent) => {
                console.log("Upload Progressing");
            }, this)
            .attachUploadAborted((oEvent: FileUploader$UploadCompleteEvent) => {
                console.log("Upload Aborted");
                if (this.busyDialog) this.busyDialog.close();
            }, this);
    }

    /**
     * Handler para el evento de upload completado
     * Aqui solo cerramos busy y abrimos mensaje de success
     * @param oEvent 
     */
    private async uploadCompleted(oEvent: FileUploader$UploadCompleteEvent) {
        console.log("Upload Finished");

        this.fileUploader.clear();
        if (this.busyDialog) this.busyDialog.close();

        MessageBox.success("Upload completed correctly");
        this.oDataModel.refresh();
    }

    /**
     * Handler para el evento de subir archivo al fileuploader
     * Aqui sacamos el objeto File (hereda de Blob) y lo mandamos a establecer como url
     * @param oEvent 
     * @returns 
     */
    public onFileUpload(oEvent: FileUploader$ChangeEvent) {
        const files = oEvent.getParameter("files");
        if (!files?.length) return;

        const fileModel = this.getView()?.getModel("fileModel") as JSONModel;
        fileModel.setProperty("/file/realType", (files[0] as File).type);
        const oldUrl = fileModel.getProperty("/file/url");
        if (oldUrl) URL.revokeObjectURL(oldUrl);
        
        const selectedFile = files[0] as File;
        const fileUrl = URL.createObjectURL(selectedFile);
        URLListValidator.validate(fileUrl);
        this.handlePreview(selectedFile, fileUrl);
    }

    /**
     * Cuando el usuario le da a subir
     * Primero creamos la entidad, y con la ID hacemos un post a /content
     * Esto en cap lo que hace es subir el fichero al bucket S3
     * @param oEvent 
     */
    public async onUploadPress(oEvent: Button$PressEvent) {
        this.busyDialog = new BusyDialog({
            title: "Uploading file",
            text: "Uploading file to SAP BTP Object Store",
        }).open();

        try {
            const fileModel = this.getView()?.getModel("fileModel") as JSONModel;
            const fileUploader = this.fileUploader;
            const oDataModel = this.oDataModel;
            const oDataListBinding = oDataModel.bindList(`/File`) as ODataListBinding;
            const fileContext = oDataListBinding.create({
                fileName: fileModel.getProperty("/file/fileName") || "",
                mediaType: fileModel.getProperty("/file/realType") || ""
            });

            await fileContext.created();
            const result = fileContext.getObject();

            fileUploader.setUploadUrl(`/odata/v4/media/File(${result.ID})/content`)

            await fileUploader.checkFileReadable();

            fileUploader.upload();
        } catch (error: any) {
            this.busyDialog.close();
            MessageBox.error(error.toString());
        }
    }

    /**
     * Manejamos el preview de imagen o pdf
     * @param file 
     * @param url 
     */
    private handlePreview(file: File, url: string) {
        const fileModel = this.getView()?.getModel("fileModel") as JSONModel;
        const type = file.type || "";

        if (type.startsWith("image/")) {
            fileModel.setProperty("/file/type", "image");
            fileModel.setProperty("/file/url", url);
        } else if (type === "application/pdf") {
            fileModel.setProperty("/file/type", "pdf");
            fileModel.setProperty("/file/url", url);
        } else {
            fileModel.setProperty("/file/type", "none");
            fileModel.setProperty("/file/url", null);
        }
    }

    public async onDelete(oEvent: Button$PressEvent) {
        this.getView()?.setBusy(true);
        try {
            const table = this.byId("uploadedFilesTable") as Table;
    
            const selectedItems = table.getSelectedContexts() as Context[];
            const promises = [];
            for (const item of selectedItems) {
                promises.push(item.delete());
            }
    
            const response = await Promise.allSettled(promises);
            MessageToast.show("File deleted correctly in Object Store");
        } catch (error: any) {
            console.error(error);
            MessageBox.error(error.toString());
        } finally {
            this.getView()?.setBusy(false);
        }
    }

    public onSelectionChange(oEvent: any) {
        const selectedItems = oEvent.getSource().getSelectedItems();
        const deleteBtn = this.byId("deleteBtn") as Button;
        deleteBtn.setEnabled(selectedItems.length > 0);
    }

}