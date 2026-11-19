import type {Request, Response, NextFunction} from "express";
import {randomUUID} from "crypto";

export function correlationId(req: Request, res: Response, next: NextFunction) {
    const id = randomUUID();
    req.correlationId = id;
    res.setHeader('X-CorrelationId', id);
    next();
}
