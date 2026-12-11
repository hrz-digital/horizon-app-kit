import { type Request } from './data.js';
export declare function actions(request: Request, structure: string, code: string): {
    items: {
        code: string;
        label: {
            en: string;
        };
        available: boolean;
    }[];
};
export declare function execute(request: Request, structure: string, code: string, action: string): {
    id: string;
    definition: string;
    definitionRevision: number;
    definitionVersion: number;
    state: string;
    dataScope: string;
    acceptedAt: string;
    startedAt: string;
    finishedAt: string;
    error: null;
    links: {};
};
export declare function interactions(request: Request): {
    items: {
        id: string;
        processInstanceId: string;
        operationInstanceId: string;
        definition: {
            presentation: string;
            placement: string;
            type: "action" | "approval" | "review";
            context: {
                structureCode: string;
                instanceCode: string;
            };
        };
        state: string;
        dataScope: string;
        createdAt: string;
        answeredAt: null;
        response: null;
        responseSchema: {
            $ref: string;
        };
        links: {};
        dueAt: null;
        overdue: boolean;
        resolutionReason: null;
        assignmentChanged: boolean;
    }[];
};
export declare function readInteraction(request: Request, id: string): {
    id: string;
    processInstanceId: string;
    operationInstanceId: string;
    definition: {
        presentation: string;
        placement: string;
        type: "action" | "approval" | "review";
        context: {
            structureCode: string;
            instanceCode: string;
        };
    };
    state: string;
    dataScope: string;
    createdAt: string;
    answeredAt: null;
    response: null;
    responseSchema: {
        $ref: string;
    };
    links: {};
    dueAt: null;
    overdue: boolean;
    resolutionReason: null;
    assignmentChanged: boolean;
};
export declare function respond(request: Request, id: string): {
    state: string;
    answeredAt: string;
    response: Record<string, any>;
    id: string;
    processInstanceId: string;
    operationInstanceId: string;
    definition: {
        presentation: string;
        placement: string;
        type: "action" | "approval" | "review";
        context: {
            structureCode: string;
            instanceCode: string;
        };
    };
    dataScope: string;
    createdAt: string;
    responseSchema: {
        $ref: string;
    };
    links: {};
    dueAt: null;
    overdue: boolean;
    resolutionReason: null;
    assignmentChanged: boolean;
};
export declare function readRun(request: Request, id: string): {
    id: string;
    definition: string;
    definitionRevision: number;
    definitionVersion: number;
    state: string;
    dataScope: string;
    acceptedAt: string;
    startedAt: string;
    finishedAt: string;
    error: null;
    links: {};
};
export declare function schema(type: string): {
    properties: {
        value: {
            enum: string[];
        };
    };
};
