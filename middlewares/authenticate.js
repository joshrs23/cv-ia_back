const jwt = require('jsonwebtoken');
const secretKey = process.env.JWT_SECRET;
const Users = require('../models/users'); 

async function authenticate(req, res, next) {

    const token = req.header('Authorization');
    const { userId } = req.body; 

    if (!token) {
        return res.json({success: false,message: "Missing token",});
    }

    if (!token.startsWith("Bearer ")) {
        return res.json({ success: false, message: "Invalid token format" });
    }

    if (!userId) {
        return res.json({ success: false, message: "userId is required" });
    }

    try {

        const decodedToken = jwt.verify(token.split(' ')[1], secretKey);

        if (!decodedToken || !decodedToken.userId) {
            return res.json({ success: false, message: "Invalid token" });
        }

        req.user = decodedToken;

        if (req.user.userId !== userId) {
            return res.json({ success: false, message: "This token does not belong to you" });
        }

        const user = await Users.findById(decodedToken.userId).select("active");

        if (!user) {
            return res.json({ success: false, message: "User not found." });
        }

        if (!user.active) {
            return res.json({ success: false, message: "User account is not active." });
        }
        
        next();

    } catch (error) {

        console.error("Error en authenticate:", error);
        return res.json({success: false,message: "Token expired or invalid",});

    }
}

module.exports = authenticate;