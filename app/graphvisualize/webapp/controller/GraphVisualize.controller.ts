import Input from "sap/m/Input";
import { InputBase$ChangeEvent } from "sap/m/InputBase";
import MessageBox from "sap/m/MessageBox";
import MessageToast from "sap/m/MessageToast";
import { Node$PressEvent } from "sap/suite/ui/commons/networkgraph/Node";
import { FilterBar$SearchEvent } from "sap/ui/comp/filterbar/FilterBar";
import Controller from "sap/ui/core/mvc/Controller";
import JSONModel from "sap/ui/model/json/JSONModel";
import ODataModel from "sap/ui/model/odata/v4/ODataModel";

interface Binding {
    SUBJECT: TripleObject;
    PREDICATE: TripleObject;
    OBJECT: TripleObject;
}

interface TripleObject {
    label: string;
    type: string;
    value: string;
}

/**
 * @namespace graphvisualize.controller
 */
export default class GraphVisualize extends Controller {
    private oDataModel: ODataModel;

    /*eslint-disable @typescript-eslint/no-empty-function*/
    public onInit(): void {
        this.oDataModel = this.getOwnerComponent()?.getModel() as ODataModel;
        this.getView()?.setModel(new JSONModel({
            nodes: null,
            groups: null,
            lines: null
        }), "graphModel");

        this.getView()?.setModel(new JSONModel({
            subject: null,
            predicate: null,
            object: null
        }), "filterModel");

        this.getView()?.setModel(new JSONModel([]), "predicatesModel");
        this.getView()?.setModel(new JSONModel([]), "objectsModel");
    }

    public async onGoPress(oEvent: FilterBar$SearchEvent): Promise<void> {
        const view = this.getView();
        view?.setBusy(true);

        try {
            const graphModel = view?.getModel("graphModel") as JSONModel;
            const filterModel = view?.getModel("filterModel") as JSONModel;
            const oDataContextBinding = this.oDataModel.bindContext('/expandNode(...)');
            const subject = filterModel.getProperty("/subject");
            // const object = filterModel.getProperty("/object");
            // const predicate = filterModel.getProperty("/predicate");

            // if (!subject || !object || !predicate) {
            //     return MessageToast.show("Please, select all filters");
            // }

            // const aParameters = [subject, predicate, object];

            oDataContextBinding.setParameter("uri", subject);

            await oDataContextBinding.invoke();
            const sparqlResponse = oDataContextBinding.getBoundContext().getObject();
            if (!sparqlResponse) return;

            console.log({ sparqlResponse });
            const transformedResponse = this._buildGraphModel(sparqlResponse);
            graphModel.setProperty("/nodes", transformedResponse.nodes);
            graphModel.setProperty("/lines", transformedResponse.lines);
            graphModel.setProperty("/groups", transformedResponse.groups);

            return MessageToast.show("Showing results");
        } catch (error: any) {
            console.error(error);
            MessageBox.error(error.message);
        } finally {
            view?.setBusy(false);
        }
    }

    private _buildGraphModel(sparqlResponse: any) {
        const bindings = sparqlResponse.value[0].results.bindings

        const nodesMap = new Map();
        const lines: {
            from: string;
            to: string;
            labelName: string;
        }[] = [];
        const groupsMap = new Map();
        const attributesMap = new Map<string, any[]>();

        function short(uri: string) {
            return uri.split(/[\/#]/).pop();
        }

        bindings.forEach((b: Binding) => {
            const sUri = b.SUBJECT.value;
            const pUri = b.PREDICATE.value;
            const o = b.OBJECT;

            const sKey = sUri;
            const sLabel = short(sUri);

            if (!attributesMap.has(sKey)) {
                attributesMap.set(sKey, []);
            }

            attributesMap.get(sKey)?.push({
                label: short(pUri),
                value: short(o.value)
            });

            // --- Nodo SUBJECT ---
            if (!nodesMap.has(sKey)) {
                nodesMap.set(sKey, {
                    key: sKey,
                    title: sLabel,
                    group: "Ubicacion",
                    attributes: attributesMap.get(sKey) || []
                });
            }

            // --- OBJECT ---
            if (o.type === "uri") {
                const oKey = o.value;
                const oLabel = short(o.value);

                if (!nodesMap.has(oKey)) {
                    nodesMap.set(oKey, {
                        key: oKey,
                        title: oLabel,
                        group: short(o.value),
                        attributes: attributesMap.get(oKey) || []
                    });

                    groupsMap.set(short(o.value), {
                        key: short(o.value),
                        title: short(o.value)
                    });
                }

                lines.push({
                    from: sKey,
                    to: oKey,
                    labelName: pUri
                });

            } else if (o.type === "literal") {
                nodesMap.get(sKey).attributes.push({
                    label: short(pUri),
                    value: o.value
                });
            }
        });

        return {
            nodes: Array.from(nodesMap.values()),
            lines,
            groups: Array.from(groupsMap.values())
        };
    }

    /**
     * onNodePress
     */
    public async onNodePress(oEvent: Node$PressEvent) {
        const view = this.getView();
        view?.setBusy(true);
        try {
            const graphModel = view?.getModel("graphModel") as JSONModel;
            const node = oEvent.getSource();
            const selectedUri = node.getKey();
            const oDataContextBinding = this.oDataModel.bindContext('/expandNode(...)');
            oDataContextBinding.setParameter("uri", selectedUri);
            await oDataContextBinding.invoke();
            const sparqlResponse = oDataContextBinding.getBoundContext().getObject();
            if (!sparqlResponse) return;

            console.log({ sparqlResponse });
            const transformedResponse = this._buildGraphModel(sparqlResponse);

            const currentNodes = graphModel.getProperty("/nodes") || [];
            const currentLines = graphModel.getProperty("/lines") || [];
            const currentGroups = graphModel.getProperty("/groups") || [];

            const nodeMap = new Map<string, any>();
            currentNodes.forEach(n => nodeMap.set(n.key, n));

            transformedResponse.nodes.forEach(n => {
                if (!nodeMap.has(n.key)) {
                    nodeMap.set(n.key, n);
                }
            });

            const lineSet = new Set<string>();
            const mergedLines: any[] = [];

            currentLines.forEach(l => {
                const id = `${l.from}|${l.to}`;
                lineSet.add(id);
                mergedLines.push(l);
            });

            transformedResponse.lines.forEach(l => {
                const id = `${l.from}|${l.to}`;
                if (!lineSet.has(id)) {
                    lineSet.add(id);
                    mergedLines.push(l);
                }
            });

            const groupMap = new Map<string, any>();
            currentGroups.forEach(g => groupMap.set(g.key, g));

            transformedResponse.groups?.forEach(g => {
                if (!groupMap.has(g.key)) {
                    groupMap.set(g.key, g);
                }
            });

            graphModel.setProperty("/nodes", Array.from(nodeMap.values()));
            graphModel.setProperty("/lines", mergedLines);
            graphModel.setProperty("/groups", Array.from(groupMap.values()));

            return MessageToast.show("Showing results");
        } catch (error: any) {
            MessageBox.error(error.cause);
        } finally {
            view?.setBusy(false);
        }
    }

}